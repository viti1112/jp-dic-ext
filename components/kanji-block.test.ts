// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { KanjiInfo } from '@/utils/kanji/types.ts';
import { renderKanjiBlock } from './kanji-block.ts';

const READ: KanjiInfo = { literal: '読', on: ['ドク', 'トク', 'トウ'], kun: ['よ.む', '-よ.み'], meanings: ['read'], strokes: 14, grade: 2 };
const BOOK: KanjiInfo = { literal: '書', on: ['ショ'], kun: ['か.く'], meanings: ['write'], strokes: 10, grade: 2 };
const ONE: KanjiInfo = { literal: '一', on: ['イチ', 'イツ'], kun: ['ひと-', 'ひと.つ'], meanings: ['one', 'one radical', 'x', 'y'], strokes: 1, grade: null };

function texts(block: HTMLElement, selector: string): string[] {
  return [...block.querySelectorAll(selector)].map((el) => el.textContent ?? '');
}

describe('renderKanjiBlock', () => {
  it('shows each kanji with its on and kun readings, meanings, strokes and grade', () => {
    const block = renderKanjiBlock('読書', 'どくしょ', [READ, BOOK])!;
    expect(texts(block, '.kanji-char')).toEqual(['読', '書']);
    expect(texts(block.querySelector('.kanji')!, '.kanji-reading')).toEqual(['ドク', 'トク', 'トウ', 'よむ', '-よみ']);
    expect(texts(block, '.kanji-meta')).toEqual(['read · 14 strokes · school grade 2', 'write · 10 strokes · school grade 2']);
    expect(block.querySelector('.kanji-label')!.getAttribute('title')).toMatch(/Chinese/);
  });

  it('highlights the reading the word uses, on in a compound, kun with dimmed okurigana', () => {
    expect(texts(renderKanjiBlock('読書', 'どくしょ', [READ, BOOK])!, '.used')).toEqual(['ドク', 'ショ']);
    const verb = renderKanjiBlock('読む', 'よむ', [READ])!;
    expect(texts(verb, '.used')).toEqual(['よむ']);
    expect(texts(verb.querySelector('.used')!, '.okurigana')).toEqual(['む']);
  });

  it('highlights nothing when the reading belongs to the whole word', () => {
    const block = renderKanjiBlock('読書', 'よみかき', [READ, BOOK])!;
    expect(block.querySelectorAll('.used')).toHaveLength(0);
  });

  it('dims affix dashes, caps meanings, and says "1 stroke" without a grade it lacks', () => {
    const block = renderKanjiBlock('一つ', 'ひとつ', [ONE])!;
    expect(texts(block, '.kanji-reading')).toEqual(['イチ', 'イツ', 'ひと-', 'ひとつ']);
    expect(texts(block, '.used')).toEqual(['ひとつ']);
    expect(texts(block, '.kanji-meta')).toEqual(['one, one radical, x · 1 stroke']);
  });

  it('keeps the used reading in view even past the first few', () => {
    const many: KanjiInfo = { ...READ, on: ['ア', 'イ', 'ウ', 'エ', 'ドク'] };
    const block = renderKanjiBlock('読書', 'どくしょ', [many, BOOK])!;
    expect(texts(block.querySelector('.kanji')!, '.kanji-reading').slice(0, 4)).toEqual(['ア', 'イ', 'ウ', 'ドク']);
  });

  it('labels the grade of secondary-school and name kanji', () => {
    expect(renderKanjiBlock('読', 'どく', [{ ...READ, grade: 8 }])!.textContent).toContain('secondary school');
    expect(renderKanjiBlock('読', 'どく', [{ ...READ, grade: 9, kun: [] }])!.textContent).toContain('name kanji');
  });

  it('renders nothing for kana-only words or without kanji data', () => {
    expect(renderKanjiBlock('すし', 'すし', [READ])).toBeNull();
    expect(renderKanjiBlock('読む', 'よむ', undefined)).toBeNull();
    expect(renderKanjiBlock('読む', 'よむ', [])).toBeNull();
  });
});
