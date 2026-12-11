import { describe, expect, it, vi } from 'vitest';
import type { DictionaryEntry } from '../dictionary/types.ts';
import { kanjiForEntries, kanjiForText, loadKanjiDictionary, MAX_KANJI_PER_MATCH } from './store.ts';
import type { KanjiInfo } from './types.ts';

function info(literal: string): KanjiInfo {
  return { literal, on: ['ドク'], kun: ['よ.む'], meanings: ['read'], strokes: 14, grade: 2 };
}

function entry(kanji: string[], readings = ['よむ']): DictionaryEntry {
  return { id: 1, kanji, readings, priority: [], senses: [{ pos: [], glosses: ['x'] }] };
}

function jsonResponse(body: unknown, ok = true): typeof fetch {
  return vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body }) as Response);
}

describe('loadKanjiDictionary', () => {
  it('loads every well-formed record and skips broken ones', async () => {
    const dictionary = await loadKanjiDictionary(
      '/k.json',
      jsonResponse({ 読: info('読'), 書: { literal: '書', on: 'ショ' }, 学: info('校') }),
    );
    expect([...dictionary.keys()]).toEqual(['読']);
  });

  it('fails on a bad response or a non-object body', async () => {
    await expect(loadKanjiDictionary('/k.json', jsonResponse({}, false))).rejects.toThrow('404');
    await expect(loadKanjiDictionary('/k.json', jsonResponse([info('読')]))).rejects.toThrow('not an object');
  });
});

describe('kanjiForEntries', () => {
  const dictionary = new Map(['読', '書', '学', '校', '生', '徒', '室'].map((c) => [c, info(c)]));

  it('gives the headwords’ kanji once each, skipping kana and unknown kanji', () => {
    const result = kanjiForEntries([entry(['読み書き']), entry(['読む']), entry([], ['すし']), entry(['猫'])], dictionary);
    expect(result.map((k) => k.literal)).toEqual(['読', '書']);
  });

  it('finds the kanji of any text, e.g. a saved word', () => {
    expect(kanjiForText('今日は読書', dictionary).map((k) => k.literal)).toEqual(['読', '書']);
  });

  it('caps the number of kanji per entry', () => {
    const result = kanjiForEntries([entry(['学校生徒読書室'])], dictionary);
    expect(result).toHaveLength(MAX_KANJI_PER_MATCH);
  });

  it('still gives a later homograph entry its kanji when the first ones used up a whole cap', () => {
    const result = kanjiForEntries([entry(['学校生徒読書']), entry(['室'])], dictionary);
    expect(result.map((k) => k.literal)).toContain('室');
  });
});
