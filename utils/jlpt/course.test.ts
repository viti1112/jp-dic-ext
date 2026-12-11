import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictionaryEntry } from '../dictionary/types.ts';
import { addCardIfNew, getAllCards, openSrsDB, reviewCardById, type SrsDB } from '../srs/db.ts';
import { createGroup, getGroups } from '../srs/groups.ts';
import { createCard } from '../srs/scheduler.ts';
import { addNextWords, courseProgress, type CourseDeps } from './course.ts';
import type { JlptFile } from './levels.ts';

const FILE: JlptFile = { levels: { n5: [1, 2, 3, 4, 99], n4: [5, 6], n3: [], n2: [], n1: [7] } };
const entry = (id: number): DictionaryEntry => ({ id, kanji: [`漢${id}`], readings: [`かな${id}`], priority: [], senses: [{ pos: ['n'], glosses: [`meaning ${id}`] }] });

let db: SrsDB;
let deps: CourseDeps;

beforeEach(async () => {
  db = await openSrsDB(`test-course-${Math.random()}`);
  deps = {
    listGroups: () => getGroups(db),
    createGroup: (name) => createGroup(db, name),
    allCards: () => getAllCards(db),
    getEntry: async (id) => (id === 99 ? null : entry(id)),
    addCard: (card, groupId) => addCardIfNew(db, card, groupId),
  };
});

describe('courseProgress', () => {
  it('counts nothing before a course starts', async () => {
    const progress = courseProgress(FILE, await getGroups(db), await getAllCards(db));
    expect(progress.map((p) => [p.level, p.total, p.added, p.groupId])).toEqual([
      ['n5', 5, 0, null],
      ['n4', 2, 0, null],
      ['n3', 0, 0, null],
      ['n2', 0, 0, null],
      ['n1', 1, 0, null],
    ]);
  });
});

describe('addNextWords', () => {
  it('creates the level group and adds words in list order, then continues where it stopped', async () => {
    const first = await addNextWords(deps, FILE, 'n5', 2, false, 1000);
    expect(first).toMatchObject({ ok: true, added: 2, remaining: 3 });
    const groups = await getGroups(db);
    expect(groups.map((g) => [g.name, g.wordCount])).toEqual([['JLPT N5', 2]]);
    const cards = await getAllCards(db);
    expect(cards.map((c) => [c.entryId, c.headword, c.reading, c.glosses, c.dueAt])).toEqual([
      [2, '漢2', 'かな2', 'meaning 2', 1000],
      [1, '漢1', 'かな1', 'meaning 1', 1000],
    ]);

    await reviewCardById(db, cards[1]!.id, 'good');
    // 99 isn't in the dictionary: it's skipped, not counted.
    expect(await addNextWords(deps, FILE, 'n5', 10, false)).toMatchObject({ ok: true, added: 2, remaining: 0 });
    const [n5] = courseProgress(FILE, await getGroups(db), await getAllCards(db));
    expect(n5).toMatchObject({ added: 4, learned: 1, groupId: groups[0]!.id });
  });

  it('puts an already saved word into the course group instead of duplicating it', async () => {
    await addCardIfNew(db, createCard(1, '漢1', 'かな1', 'mine', 0));
    await addNextWords(deps, FILE, 'n5', 1, false);
    const cards = await getAllCards(db);
    expect(cards).toHaveLength(1);
    expect(cards[0]!.glosses).toBe('mine');
    expect(cards[0]!.groupIds).toHaveLength(1);
  });

  it('keeps Pro levels and big batches for Pro', async () => {
    expect(await addNextWords(deps, FILE, 'n4', 10, false)).toEqual({ ok: false, reason: 'pro' });
    expect(await addNextWords(deps, FILE, 'n4', 10, true)).toMatchObject({ ok: true, added: 2 });
    const big: JlptFile = { ...FILE, levels: { ...FILE.levels, n5: Array.from({ length: 30 }, (_, i) => i + 100) } };
    expect(await addNextWords(deps, big, 'n5', 20, false)).toMatchObject({ added: 10 });
    expect(await addNextWords(deps, big, 'n5', 20, true)).toMatchObject({ added: 20 });
  });

  it('reuses a group named like the course, in any case', async () => {
    await createGroup(db, 'jlpt n1');
    await addNextWords(deps, FILE, 'n1', 10, true);
    expect((await getGroups(db)).map((g) => [g.name, g.wordCount])).toEqual([['jlpt n1', 1]]);
  });

  it('finds a group another tab created meanwhile, and reports failures', async () => {
    const raced = await createGroup(db, 'JLPT N5');
    const listGroups = vi.fn().mockResolvedValueOnce([]).mockImplementation(() => getGroups(db));
    expect(await addNextWords({ ...deps, listGroups }, FILE, 'n5', 1, false)).toMatchObject({ ok: true, groupId: raced.ok && raced.group.id });
    expect(await addNextWords({ ...deps, listGroups: async () => [], createGroup: async () => ({ ok: false, reason: 'duplicate' }) }, FILE, 'n5', 1, false)).toEqual({ ok: false, reason: 'group' });
    expect(await addNextWords({ ...deps, allCards: async () => null }, FILE, 'n5', 1, false)).toEqual({ ok: false, reason: 'cards' });
  });
});
