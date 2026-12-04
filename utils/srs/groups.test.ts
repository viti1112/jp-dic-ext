import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { beforeEach, describe, expect, it } from 'vitest';
import { addCardIfNew, deleteCard, getAllCards, openSrsDB, type SrsDB } from './db.ts';
import {
  addCardToGroup,
  createGroup,
  deleteGroup,
  getGroupCards,
  getGroups,
  MAX_GROUP_NAME_LENGTH,
  normalizeGroupName,
  removeCardFromGroup,
} from './groups.ts';
import { createCard } from './scheduler.ts';

const NOW = 1_700_000_000_000;
let db: SrsDB;

beforeEach(async () => {
  db = await openSrsDB(`test-groups-${Math.random()}`);
});

async function newGroup(name: string) {
  const result = await createGroup(db, name, NOW);
  if (!result.ok) throw new Error(result.reason);
  return result.group;
}

describe('createGroup', () => {
  it('creates a group with the given (tidied) name', async () => {
    const group = await newGroup('  JLPT   N5 ');
    expect(group.name).toBe('JLPT N5');
    expect((await getGroups(db)).map((g) => g.name)).toEqual(['JLPT N5']);
  });

  it('rejects an empty, too long, or duplicate name', async () => {
    await newGroup('Food');
    expect(await createGroup(db, '   ')).toEqual({ ok: false, reason: 'empty' });
    expect(await createGroup(db, 'x'.repeat(MAX_GROUP_NAME_LENGTH + 1))).toEqual({ ok: false, reason: 'too-long' });
    expect(await createGroup(db, 'food')).toEqual({ ok: false, reason: 'duplicate' });
    expect(await getGroups(db)).toHaveLength(1);
  });

  it('normalizeGroupName trims and collapses spaces', () => {
    expect(normalizeGroupName('  a   b ')).toBe('a b');
  });
});

describe('adding words to groups', () => {
  it('addCardIfNew can put a new word straight into a group', async () => {
    const group = await newGroup('Animals');
    const card = await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), group.id);
    expect(card.groupIds).toEqual([group.id]);
    expect((await getGroupCards(db, group.id))!.map((c) => c.id)).toEqual([card.id]);
  });

  it('adding an already-saved word to another group keeps it as one word in both groups', async () => {
    const a = await newGroup('A');
    const b = await newGroup('B');
    await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), a.id);
    const again = await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), b.id);
    expect(again.groupIds).toEqual([a.id, b.id]);
    expect(await getAllCards(db)).toHaveLength(1);
    expect((await getGroups(db)).map((g) => g.wordCount)).toEqual([1, 1]);
  });

  it('addCardToGroup adds an existing word once, and reports a missing word or group', async () => {
    const group = await newGroup('A');
    const card = await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW));
    expect(await addCardToGroup(db, card.id, group.id)).toBe(true);
    expect(await addCardToGroup(db, card.id, group.id)).toBe(true);
    expect((await getAllCards(db))[0]!.groupIds).toEqual([group.id]);
    expect(await addCardToGroup(db, 999, group.id)).toBe(false);
    expect(await addCardToGroup(db, card.id, 999)).toBe(false);
  });
});

describe('removing', () => {
  it('removeCardFromGroup takes the word out of that group only, keeping the word', async () => {
    const a = await newGroup('A');
    const b = await newGroup('B');
    const card = await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), a.id);
    await addCardToGroup(db, card.id, b.id);
    expect(await removeCardFromGroup(db, card.id, a.id)).toBe(true);
    expect(await getGroupCards(db, a.id)).toEqual([]);
    expect((await getGroupCards(db, b.id))!.map((c) => c.id)).toEqual([card.id]);
    expect(await getAllCards(db)).toHaveLength(1);
    expect(await removeCardFromGroup(db, card.id, a.id)).toBe(false);
  });

  it('deleting a word entirely also removes it from its groups', async () => {
    const group = await newGroup('A');
    const card = await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), group.id);
    await deleteCard(db, card.id);
    expect(await getGroupCards(db, group.id)).toEqual([]);
    expect((await getGroups(db))[0]!.wordCount).toBe(0);
  });

  it('deleteGroup removes the group but keeps its words', async () => {
    const group = await newGroup('A');
    await addCardIfNew(db, createCard(1, '猫', 'ねこ', 'cat', NOW), group.id);
    expect(await deleteGroup(db, group.id)).toBe(true);
    expect(await getGroups(db)).toEqual([]);
    expect(await getGroupCards(db, group.id)).toBeNull();
    const [card] = await getAllCards(db);
    expect(card!.groupIds).toEqual([]);
    expect(await deleteGroup(db, group.id)).toBe(false);
  });
});

describe('upgrading an existing word list', () => {
  it('keeps the words saved before groups existed, with no groups', async () => {
    const name = `test-upgrade-${Math.random()}`;
    const v1 = await openDB(name, 1, {
      upgrade(old) {
        const store = old.createObjectStore('cards', { keyPath: 'id', autoIncrement: true });
        store.createIndex('dueAt', 'dueAt');
        store.createIndex('entryId', 'entryId');
      },
    });
    await v1.add('cards', createCard(1, '猫', 'ねこ', 'cat', NOW));
    v1.close();

    const upgraded = await openSrsDB(name);
    const cards = await getAllCards(upgraded);
    expect(cards.map((c) => c.headword)).toEqual(['猫']);
    expect(cards[0]!.groupIds).toBeUndefined();
    expect(await getGroups(upgraded)).toEqual([]);
  });
});

describe('runGroupOperation', () => {
  it('dispatches every operation to the matching group function', async () => {
    const { runGroupOperation } = await import('./group-operations.ts');
    const created = await runGroupOperation(db, { op: 'create', name: 'Verbs' });
    expect(created.ok).toBe(true);
    const groupId = created.ok ? created.group.id : -1;
    const card = await addCardIfNew(db, createCard(1, '読む', 'よむ', 'to read', NOW));
    expect(await runGroupOperation(db, { op: 'addCard', cardId: card.id, groupId })).toBe(true);
    expect((await runGroupOperation(db, { op: 'list' }))[0]).toMatchObject({ name: 'Verbs', wordCount: 1 });
    expect((await runGroupOperation(db, { op: 'cards', groupId }))!.map((c) => c.id)).toEqual([card.id]);
    expect(await runGroupOperation(db, { op: 'removeCard', cardId: card.id, groupId })).toBe(true);
    expect(await runGroupOperation(db, { op: 'delete', groupId })).toBe(true);
  });
});
