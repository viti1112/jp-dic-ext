import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportSrsData, importSrsData, MAX_BACKUP_CARDS, parseBackup, type SrsBackup } from './backup.ts';
import { addCardIfNew, getAllCards, openSrsDB, type SrsDB } from './db.ts';
import { createGroup, getGroups } from './groups.ts';
import { createCard } from './scheduler.ts';

const NOW = 1_700_000_000_000;
let db: SrsDB;

beforeEach(async () => {
  db = await openSrsDB(`test-backup-${Math.random()}`);
});

async function seed(target: SrsDB) {
  const verbs = await createGroup(target, 'Verbs', NOW);
  if (!verbs.ok) throw new Error('seed failed');
  await addCardIfNew(target, { ...createCard(1, '読む', 'よむ', 'to read', NOW), repetitions: 3, intervalDays: 6 }, verbs.group.id);
  await addCardIfNew(target, createCard(2, '水', 'みず', 'water', NOW));
  return verbs.group;
}

describe('exportSrsData', () => {
  it('writes every word and group, tagged with the app and format version', async () => {
    await seed(db);
    const backup = await exportSrsData(db, NOW);
    expect(backup).toMatchObject({ app: 'KanjiFlow', format: 1, exportedAt: NOW });
    expect(backup.cards.map((c) => c.headword).sort()).toEqual(['水', '読む']);
    expect(backup.groups.map((g) => g.name)).toEqual(['Verbs']);
  });
});

describe('importSrsData', () => {
  it('restores words, their progress and their groups into an empty install', async () => {
    const source = await openSrsDB(`test-backup-src-${Math.random()}`);
    await seed(source);
    const backup = await exportSrsData(source, NOW);

    const result = await importSrsData(db, JSON.parse(JSON.stringify(backup)));
    expect(result).toEqual({ ok: true, addedWords: 2, updatedWords: 0, addedGroups: 1 });
    const cards = await getAllCards(db);
    const read = cards.find((c) => c.headword === '読む')!;
    expect(read).toMatchObject({ repetitions: 3, intervalDays: 6 });
    const [group] = await getGroups(db);
    expect(group).toMatchObject({ name: 'Verbs', wordCount: 1 });
    expect(read.groupIds).toEqual([group!.id]);
  });

  it('merges into existing data: same-named groups and already-saved words are not duplicated', async () => {
    const verbs = await seed(db);
    const backup: SrsBackup = await exportSrsData(db, NOW);
    const other = await createGroup(db, 'Food', NOW);
    if (!other.ok) throw new Error('setup');

    // A backup that also puts 水 in "verbs" (different case) and adds a new word.
    const edited: SrsBackup = {
      ...backup,
      groups: [...backup.groups.map((g) => ({ ...g, name: 'verbs' }))],
      cards: [
        ...backup.cards.map((c) => (c.headword === '水' ? { ...c, groupIds: [verbs.id] } : c)),
        { ...createCard(3, '猫', 'ねこ', 'cat', NOW), id: 99, groupIds: [verbs.id] },
      ],
    };
    const result = await importSrsData(db, edited);
    expect(result).toEqual({ ok: true, addedWords: 1, updatedWords: 1, addedGroups: 0 });

    const groups = await getGroups(db);
    expect(groups.map((g) => [g.name, g.wordCount])).toEqual([
      ['Verbs', 3],
      ['Food', 0],
    ]);
    expect(await getAllCards(db)).toHaveLength(3);
  });

  it('rejects a file that is not a KanjiFlow backup, and changes nothing', async () => {
    await seed(db);
    for (const bad of [null, 'text', { app: 'Other', format: 1, cards: [], groups: [] }, { app: 'KanjiFlow', format: 99, cards: [], groups: [] }]) {
      expect(await importSrsData(db, bad)).toEqual({ ok: false, reason: 'not-a-backup' });
    }
    expect(await getAllCards(db)).toHaveLength(2);
  });

  it('rejects a backup with a malformed word or group as a whole, rather than importing part of it', async () => {
    const backup = await exportSrsData(db, NOW);
    const broken = { ...backup, cards: [{ ...createCard(5, '本', 'ほん', 'book', NOW), id: 1, easeFactor: 'high' }] };
    expect(await importSrsData(db, broken)).toEqual({ ok: false, reason: 'invalid' });
    expect(await importSrsData(db, { ...backup, groups: [{ id: 1, name: '', createdAt: NOW }] })).toEqual({ ok: false, reason: 'invalid' });
    expect(await getAllCards(db)).toHaveLength(0);
  });

  it('rejects an absurdly large backup', () => {
    const cards = Array.from({ length: MAX_BACKUP_CARDS + 1 }, (_, i) => ({ ...createCard(i, 'a', 'a', 'a', NOW), id: i + 1 }));
    expect(parseBackup({ app: 'KanjiFlow', format: 1, exportedAt: NOW, cards, groups: [] })).toEqual({ ok: false, reason: 'too-large' });
  });
});
