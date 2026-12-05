import { describe, expect, it } from 'vitest';
import { alignReadings, isKanji, kanjiIn, kunParts, toHiragana } from './readings.ts';
import type { KanjiInfo } from './types.ts';

function kanji(literal: string, on: string[], kun: string[] = []): KanjiInfo {
  return { literal, on, kun, meanings: [], strokes: 1, grade: null };
}

const DICT = new Map<string, KanjiInfo>(
  [
    kanji('読', ['ドク', 'トク', 'トウ'], ['よ.む', '-よ.み']),
    kanji('書', ['ショ'], ['か.く', '-が.き', '-がき']),
    kanji('学', ['ガク'], ['まな.ぶ']),
    kanji('校', ['コウ', 'キョウ']),
    kanji('日', ['ニチ', 'ジツ'], ['ひ', '-び', '-か']),
    kanji('本', ['ホン'], ['もと']),
    kanji('今', ['コン', 'キン'], ['いま']),
    kanji('人', ['ジン', 'ニン'], ['ひと', '-り', '-と']),
    kanji('国', ['コク'], ['くに']),
    kanji('食', ['ショク', 'ジキ'], ['く.う', 'た.べる']),
  ].map((k) => [k.literal, k]),
);

describe('character helpers', () => {
  it('tells kanji from kana and picks the kanji out of a word once each', () => {
    expect(isKanji('読')).toBe(true);
    expect(isKanji('よ')).toBe(false);
    expect(isKanji('ヨ')).toBe(false);
    expect(isKanji('々')).toBe(false);
    expect(kanjiIn('読み書き読む')).toEqual(['読', '書']);
  });

  it('turns katakana into hiragana', () => {
    expect(toHiragana('ドク')).toBe('どく');
    expect(toHiragana('コーヒー')).toBe('こーひー');
  });

  it('splits a kun reading into stem and okurigana, dropping affix dashes', () => {
    expect(kunParts('よ.む')).toEqual({ stem: 'よ', okurigana: 'む' });
    expect(kunParts('-よ.み')).toEqual({ stem: 'よ', okurigana: 'み' });
    expect(kunParts('ひ')).toEqual({ stem: 'ひ', okurigana: '' });
  });
});

describe('alignReadings', () => {
  it('finds the on reading each kanji takes in a compound', () => {
    expect(alignReadings('読書', 'どくしょ', DICT)).toEqual({ 読: 'ドク', 書: 'ショ' });
  });

  it('finds a kun reading with its okurigana written in kana', () => {
    expect(alignReadings('読む', 'よむ', DICT)).toEqual({ 読: 'よ.む' });
    expect(alignReadings('食べる', 'たべる', DICT)).toEqual({ 食: 'た.べる' });
    // A prefix reading with the same stem (ひと-) loses to the one whose okurigana is written out.
    expect(alignReadings('一つ', 'ひとつ', new Map([['一', kanji('一', ['イチ'], ['ひと-', 'ひと.つ'])]]))).toEqual({ 一: 'ひと.つ' });
  });

  it('handles the sound changes compounds make: っ for a final つ/く/ち/き, and rendaku voicing', () => {
    expect(alignReadings('学校', 'がっこう', DICT)).toEqual({ 学: 'ガク', 校: 'コウ' });
  });

  it('voices the first sound of a later kanji (rendaku)', () => {
    expect(alignReadings('本国', 'ほんごく', DICT)).toEqual({ 本: 'ホン', 国: 'コク' });
    expect(alignReadings('日々', 'ひび', DICT)).toBeNull(); // 々 repeats the kanji - not handled, so no guess
    expect(alignReadings('人々', 'ひとびと', DICT)).toBeNull();
  });

  it('gives up (null) on a reading that belongs to the whole word, not its kanji', () => {
    expect(alignReadings('今日', 'きょう', DICT)).toBeNull();
    expect(alignReadings('日本', 'にほん', DICT)).toBeNull(); // 日 as に isn't one of its listed readings
  });

  it('returns null for a kanji it has no data for, and {} for a kana-only word', () => {
    expect(alignReadings('猫', 'ねこ', DICT)).toBeNull();
    expect(alignReadings('すし', 'すし', DICT)).toEqual({});
  });
});
