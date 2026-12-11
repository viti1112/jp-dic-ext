import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../dictionary/types.ts';
import { conjugate } from './conjugate.ts';

function entry(kanji: string[], reading: string, ...pos: string[]): DictionaryEntry {
  return { id: 1, kanji, readings: [reading], priority: [], senses: [{ pos, glosses: ['x'] }] };
}

function formsOf(e: DictionaryEntry): Record<string, string> {
  const result = conjugate(e)!;
  return Object.fromEntries(result.forms.map((f) => [f.label, `${f.written}/${f.reading}`]));
}

describe('conjugate', () => {
  it('builds godan forms on both the kanji and the kana spelling', () => {
    const forms = formsOf(entry(['読む'], 'よむ', 'v5m', 'vt'));
    expect(forms['Polite (ます)']).toBe('読みます/よみます');
    expect(forms['Negative (ない)']).toBe('読まない/よまない');
    expect(forms['て-form']).toBe('読んで/よんで');
    expect(forms['Past (た)']).toBe('読んだ/よんだ');
    expect(forms['Potential (can do)']).toBe('読める/よめる');
    expect(forms['Volitional (let’s)']).toBe('読もう/よもう');
    expect(forms['Imperative (command)']).toBe('読め/よめ');
    expect(conjugate(entry(['読む'], 'よむ', 'v5m'))!.base).toEqual({ label: 'Dictionary form', written: '読む', reading: 'よむ' });
  });

  it('handles ichidan, 行く, 来る and する', () => {
    expect(formsOf(entry(['食べる'], 'たべる', 'v1'))['Potential / passive']).toBe('食べられる/たべられる');
    expect(formsOf(entry(['行く'], 'いく', 'v5k-s'))['て-form']).toBe('行って/いって');
    const kuru = formsOf(entry(['来る'], 'くる', 'vk'));
    expect(kuru['Negative (ない)']).toBe('来ない/こない');
    expect(kuru['Polite (ます)']).toBe('来ます/きます');
    expect(formsOf(entry([], 'する', 'vs-i'))['Past (た)']).toBe('した/した');
    // する's only kanji spelling, 為る, doesn't end in する: the table falls back to kana.
    expect(conjugate(entry(['為る'], 'する', 'vs-i', 'vt'))!.base.written).toBe('する');
    expect(formsOf(entry(['為る'], 'する', 'vs-i'))['Polite (ます)']).toBe('します/します');
  });

  it('conjugates a する-noun as noun + する', () => {
    const result = conjugate(entry(['勉強'], 'べんきょう', 'n', 'vs', 'vt'))!;
    expect(result.base.written).toBe('勉強する');
    expect(formsOf(entry(['勉強'], 'べんきょう', 'n', 'vs'))['Polite (ます)']).toBe('勉強します/べんきょうします');
  });

  it('gives ある the negative ない', () => {
    const forms = formsOf(entry(['有る', '在る'], 'ある', 'v5r-i', 'vi'));
    expect(forms['Negative (ない)']).toBe('ない/ない');
    expect(forms['Negative past']).toBe('なかった/なかった');
    expect(forms['Polite (ます)']).toBe('有ります/あります');
    expect(forms['Potential (can do)']).toBeUndefined(); // あれる is not a word
    expect(forms['Passive']).toBeUndefined();
    expect(forms['Causative (make / let)']).toBeUndefined();
  });

  it('conjugates i-adjectives, いい through よい, and na-adjectives', () => {
    expect(formsOf(entry(['高い'], 'たかい', 'adj-i'))['Negative (ない)']).toBe('高くない/たかくない');
    expect(formsOf(entry(['良い'], 'いい', 'adj-ix'))['Past (た)']).toBe('良かった/よかった');
    expect(formsOf(entry(['格好いい'], 'かっこいい', 'adj-ix'))['Negative (ない)']).toBe('格好よくない/かっこよくない');
    const na = formsOf(entry(['静か'], 'しずか', 'adj-na'));
    expect(na['Before a noun']).toBe('静かな/しずかな');
    expect(na['Negative']).toBe('静かじゃない/しずかじゃない');
  });

  it('gives くれる its command くれ, 下さる ください and 問う 問うて', () => {
    const kureru = formsOf(entry(['呉れる'], 'くれる', 'v1-s'));
    expect(kureru['Polite (ます)']).toBe('呉れます/くれます');
    expect(kureru['Imperative (command)']).toBe('呉れ/くれ');
    const kudasaru = formsOf(entry(['下さる'], 'くださる', 'v5aru'));
    expect(kudasaru['Polite (ます)']).toBe('下さいます/くださいます');
    expect(kudasaru['Imperative (command)']).toBe('下さい/ください');
    const tou = formsOf(entry(['問う'], 'とう', 'v5u-s'));
    expect(tou['て-form']).toBe('問うて/とうて');
    expect(tou['Past (た)']).toBe('問うた/とうた');
  });

  it('returns null for words that do not conjugate', () => {
    expect(conjugate(entry(['猫'], 'ねこ', 'n'))).toBeNull();
    expect(conjugate({ ...entry(['猫'], 'ねこ', 'v5m'), readings: [] })).toBeNull();
  });
});
