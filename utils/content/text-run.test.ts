// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { characterIndexAtPoint, extractTextRun, isInsideRubyText, isInteractiveElement } from './text-run.ts';

describe('isInsideRubyText', () => {
  it('is false for a plain text node', () => {
    document.body.innerHTML = '<p>読む</p>';
    const textNode = document.querySelector('p')!.firstChild!;
    expect(isInsideRubyText(textNode)).toBe(false);
  });

  it('is true for text inside <rt> (furigana)', () => {
    document.body.innerHTML = '<ruby>読<rt>よ</rt></ruby>';
    const rtTextNode = document.querySelector('rt')!.firstChild!;
    expect(isInsideRubyText(rtTextNode)).toBe(true);
  });

  it('is false for the ruby base text itself, only its <rt> child is excluded', () => {
    document.body.innerHTML = '<ruby>読<rt>よ</rt></ruby>';
    const baseTextNode = document.querySelector('ruby')!.firstChild!;
    expect(isInsideRubyText(baseTextNode)).toBe(false);
  });
});

describe('extractTextRun', () => {
  it('extracts the full text node and the given offset', () => {
    document.body.innerHTML = '<p>読みません</p>';
    const textNode = document.querySelector('p')!.firstChild!;
    expect(extractTextRun(textNode, 2)).toEqual({ text: '読みません', cursorIndex: 2 });
  });

  it('returns null for a non-text node (e.g. an element)', () => {
    document.body.innerHTML = '<p>読む</p>';
    expect(extractTextRun(document.querySelector('p')!, 0)).toBeNull();
  });

  it('returns null inside furigana', () => {
    document.body.innerHTML = '<ruby>読<rt>よ</rt></ruby>';
    const rtTextNode = document.querySelector('rt')!.firstChild!;
    expect(extractTextRun(rtTextNode, 0)).toBeNull();
  });

  it('returns null for an out-of-range offset', () => {
    document.body.innerHTML = '<p>読む</p>';
    const textNode = document.querySelector('p')!.firstChild!;
    expect(extractTextRun(textNode, 99)).toBeNull();
    expect(extractTextRun(textNode, -1)).toBeNull();
  });
});

describe('extractTextRun across elements', () => {
  const firstText = (selector: string) => document.querySelector(selector)!.firstChild!;

  it('continues a word split across elements inside a link', () => {
    document.body.innerHTML = '<p><a href="#"><span id="s">日本</span><span>語</span></a>を勉強</p>';
    expect(extractTextRun(firstText('#s'), 0)).toEqual({ text: '日本語を勉強', cursorIndex: 0 });
  });

  it('continues out of a link into the text after it', () => {
    document.body.innerHTML = '<p><a id="a" href="#">猫</a>についての記事</p>';
    expect(extractTextRun(firstText('#a'), 0)?.text).toBe('猫についての記事');
  });

  it('skips furigana when continuing through ruby', () => {
    document.body.innerHTML = '<p><ruby id="r">日<rt>に</rt>本<rt>ほん</rt></ruby>語</p>';
    expect(extractTextRun(firstText('#r'), 0)?.text).toBe('日本語');
  });

  it('stops at a line break and at a block boundary', () => {
    document.body.innerHTML = '<p id="a">日本<br>語</p><p>犬</p><div><p id="b">猫</p>鳥</div>';
    expect(extractTextRun(firstText('#a'), 0)?.text).toBe('日本');
    expect(extractTextRun(document.querySelector('#a')!.lastChild!, 0)?.text).toBe('語');
    expect(extractTextRun(firstText('#b'), 0)?.text).toBe('猫');
  });

  it('stops collecting once maxAhead characters past the cursor are available', () => {
    document.body.innerHTML = '<p><b id="b">一二</b><i>三四</i><u>五六</u></p>';
    expect(extractTextRun(firstText('#b'), 1, 3)?.text).toBe('一二三四');
  });
});

describe('characterIndexAtPoint', () => {
  // Fake layout: every character is a 10x10 box in a row starting at x=0.
  const rectOf = (_node: Text, index: number) => new DOMRect(index * 10, 0, 10, 10);
  const textNode = () => {
    document.body.innerHTML = '<p><a href="#">猫</a></p>';
    return document.querySelector('a')!.firstChild as Text;
  };

  it('keeps the caret offset when the point is over that character', () => {
    expect(characterIndexAtPoint(textNode(), 0, 2, 5, rectOf)).toBe(0);
  });

  it('steps back one character when the caret landed after the glyph under the point (its right half)', () => {
    expect(characterIndexAtPoint(textNode(), 1, 8, 5, rectOf)).toBe(0);
  });

  it('leaves the offset alone when the point is over neither neighbour (e.g. past the end of the line)', () => {
    expect(characterIndexAtPoint(textNode(), 1, 50, 5, rectOf)).toBe(1);
  });
});

describe('isInteractiveElement', () => {
  it('is false for plain text', () => {
    document.body.innerHTML = '<p id="t">読む</p>';
    expect(isInteractiveElement(document.getElementById('t'))).toBe(false);
  });

  it.each(['a', 'button', 'input', 'textarea', 'select'])('is true for a %s element', (tag) => {
    document.body.innerHTML = `<${tag} id="t"></${tag}>`;
    expect(isInteractiveElement(document.getElementById('t'))).toBe(true);
  });

  it('is true for text nested inside a link, not just the link itself', () => {
    document.body.innerHTML = '<a href="#"><span id="t">読む</span></a>';
    expect(isInteractiveElement(document.getElementById('t'))).toBe(true);
  });

  it('is true for [role="button"] and [contenteditable]', () => {
    document.body.innerHTML = '<div id="a" role="button"></div><div id="b" contenteditable="true"></div>';
    expect(isInteractiveElement(document.getElementById('a'))).toBe(true);
    expect(isInteractiveElement(document.getElementById('b'))).toBe(true);
  });

  it('is false for a non-Element target (e.g. a text node)', () => {
    document.body.innerHTML = '<p>読む</p>';
    expect(isInteractiveElement(document.querySelector('p')!.firstChild)).toBe(false);
  });

  it('is false for null', () => {
    expect(isInteractiveElement(null)).toBe(false);
  });
});
