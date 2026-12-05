import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDictionaryDB, seedIfEmpty, type DictionaryDB } from './db.ts';
import { lookupAtCursor } from './lookup.ts';
import type { DictionaryEntry } from './types.ts';

const FIXTURE_ENTRIES: DictionaryEntry[] = [
  { id: 1, kanji: ['読む'], readings: ['よむ'], priority: ['ichi1'], senses: [{ pos: ['v5m'], glosses: ['to read'] }] },
  { id: 2, kanji: ['読'], readings: ['よみ'], priority: [], senses: [{ pos: ['n'], glosses: ['reading (of a kanji)'] }] },
  { id: 3, kanji: ['犬'], readings: ['いぬ'], priority: ['ichi1'], senses: [{ pos: ['n'], glosses: ['dog'] }] },
  { id: 4, kanji: ['橋'], readings: ['はし'], priority: ['nf05'], senses: [{ pos: ['n'], glosses: ['bridge'] }] },
  { id: 5, kanji: ['箸'], readings: ['はし'], priority: ['nf19'], senses: [{ pos: ['n'], glosses: ['chopsticks'] }] },
  // JMdict lists ボー first; ボウ is the second spelling of the same word.
  { id: 6, kanji: [], readings: ['ボー', 'ボウ'], priority: ['gai1'], senses: [{ pos: ['n'], glosses: ['bow (weapon)'] }] },
  { id: 7, kanji: ['棒'], readings: ['ぼう'], priority: ['ichi1'], senses: [{ pos: ['n'], glosses: ['stick'] }] },
  { id: 8, kanji: ['日本'], readings: ['にほん', 'にっぽん'], priority: ['ichi1'], senses: [{ pos: ['n'], glosses: ['Japan'] }] },
  { id: 9, kanji: ['嗅ぐ', '嗅ぐ'.replace('嗅', '臭')], readings: ['かぐ'], priority: [], senses: [{ pos: ['v5g'], glosses: ['to sniff'] }] },
];

let db: DictionaryDB;

beforeEach(async () => {
  db = await openDictionaryDB(`test-lookup-${Math.random()}`);
  globalThis.fetch = vi.fn(async () => ({ json: async () => FIXTURE_ENTRIES }) as Response);
  await seedIfEmpty(db, 'fake://dictionary.json', 'fake://version.json');
});

describe('lookupAtCursor', () => {
  it('prefers the longest match over a shorter accidental hit on a prefix', async () => {
    // "読" alone is entry #2 (n, "reading"); the full word starting here
    // deinflects to 読む (v5m) via polite-negative. Longest-match must win.
    const text = '読みません';
    const match = await lookupAtCursor(db, text, 0);
    expect(match?.matchedText).toBe('読みません');
    expect(match?.entries.map((e) => e.id)).toEqual([1]);
    expect(match?.reasons).toEqual(['polite-negative']);
  });

  it('falls back to a shorter match when the longer substring has no dictionary hit', async () => {
    // "読" + "x" has no entry; the engine must back off to length 1 and find 読.
    const match = await lookupAtCursor(db, '読x', 0);
    expect(match?.matchedText).toBe('読');
    expect(match?.entries.map((e) => e.id)).toEqual([2]);
    expect(match?.reasons).toEqual([]);
  });

  it('matches a plain dictionary-form word with an empty reasons chain', async () => {
    const match = await lookupAtCursor(db, '犬が好き', 0);
    expect(match?.matchedText).toBe('犬');
    expect(match?.reasons).toEqual([]);
    expect(match?.entries.map((e) => e.id)).toEqual([3]);
  });

  it('starts matching from cursorIndex, not from the start of the text', async () => {
    const text = 'xx読む';
    const match = await lookupAtCursor(db, text, 2);
    expect(match?.matchedText).toBe('読む');
    expect(match?.entries.map((e) => e.id)).toEqual([1]);
  });

  it('ranks homographs by frequency (橋 before 箸, per JMdict nf05 vs nf19)', async () => {
    const match = await lookupAtCursor(db, 'はし', 0);
    expect(match?.entries.map((e) => e.id)).toEqual([4, 5]);
  });

  it('respects maxLength', async () => {
    // 読みません is 5 chars; capping at 2 should prevent the length-5 match
    // from ever being tried, leaving only the length-1 match on 読.
    const match = await lookupAtCursor(db, '読みません', 0, 2);
    expect(match?.matchedText).toBe('読');
  });

  it('returns null without throwing when 0 characters remain at the cursor', async () => {
    const text = '読む';
    await expect(lookupAtCursor(db, text, text.length)).resolves.toBeNull();
  });

  it('returns null when nothing in the text matches anything', async () => {
    await expect(lookupAtCursor(db, 'xyz123', 0)).resolves.toBeNull();
  });

  it('returns null without throwing when cursorIndex is past the end of the text', async () => {
    await expect(lookupAtCursor(db, '読む', 5)).resolves.toBeNull();
  });

  it('reports the deinflection reasons of the top-ranked entry, not of whichever candidate matched first', async () => {
    // よめ is both a plain noun (嫁, no priority tags) and the imperative of
    // 読む (ichi1). Frequency ranking puts 読む first, so the reasons must be
    // the imperative chain - not the empty chain of the depth-0 noun match.
    const extra: DictionaryEntry = {
      id: 6,
      kanji: ['嫁'],
      readings: ['よめ'],
      priority: [],
      senses: [{ pos: ['n'], glosses: ['bride'] }],
    };
    const homographDb = await openDictionaryDB(`test-lookup-reasons-${Math.random()}`);
    globalThis.fetch = vi.fn(async () => ({ json: async () => [...FIXTURE_ENTRIES, extra] }) as Response);
    await seedIfEmpty(homographDb, 'fake://dictionary.json', 'fake://version.json');

    const match = await lookupAtCursor(homographDb, 'よめ', 0);
    expect(match?.entries.map((e) => e.id)).toEqual([1, 6]);
    expect(match?.reasons).toEqual(['imperative']);
  });

  it('looks each distinct dictionary-form candidate up at most once per call', async () => {
    const getAll = vi.spyOn(IDBIndex.prototype, 'getAll');
    try {
      await lookupAtCursor(db, '読みません', 0);
      const queriedTerms = getAll.mock.calls
        .filter((_, i) => (getAll.mock.contexts[i] as IDBIndex).name === 'kanji')
        .map(([term]) => String(term));
      expect(queriedTerms.length).toBeGreaterThan(0);
      expect(queriedTerms.length).toBe(new Set(queriedTerms).size);
    } finally {
      getAll.mockRestore();
    }
  });
});

describe('which spelling of the word is shown', () => {
  it('puts the reading that was actually hovered first, not JMdict’s first one (ボウ, not ボー)', async () => {
    const match = await lookupAtCursor(db, 'ボウ', 0);
    expect(match?.matchedText).toBe('ボウ');
    expect(match?.entries[0]).toMatchObject({ id: 6, readings: ['ボウ', 'ボー'] });
  });

  it('does the same for a kanji word read one of its other ways, and for a variant kanji spelling', async () => {
    expect((await lookupAtCursor(db, 'にっぽん', 0))?.entries[0]?.readings).toEqual(['にっぽん', 'にほん']);
    expect((await lookupAtCursor(db, 'にほん', 0))?.entries[0]?.readings).toEqual(['にほん', 'にっぽん']);
    expect((await lookupAtCursor(db, '臭いだ', 0))?.entries[0]).toMatchObject({ id: 9, kanji: ['臭ぐ', '嗅ぐ'], readings: ['かぐ'] });
  });

  it('never changes the stored entry objects themselves', async () => {
    await lookupAtCursor(db, 'ボウ', 0);
    expect(FIXTURE_ENTRIES[5]!.readings).toEqual(['ボー', 'ボウ']);
  });

  it('also looks katakana up as hiragana, the way on readings are written (ボウ -> 棒), keeping the katakana word first', async () => {
    const match = await lookupAtCursor(db, 'ボウ', 0);
    expect(match?.entries.map((e) => e.id)).toEqual([6, 7]);
    expect((await lookupAtCursor(db, 'イヌ', 0))?.entries.map((e) => e.id)).toEqual([3]);
  });
});
