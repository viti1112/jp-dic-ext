export interface TextRun {
  text: string;
  cursorIndex: number;
}

/** True if `node` sits inside a `<rt>` (furigana) element — we never want to pop up a lookup over ruby annotation text. */
export function isInsideRubyText(node: Node): boolean {
  let el: Element | null = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (el) {
    if (el.tagName === 'RT') return true;
    el = el.parentElement;
  }
  return false;
}

/** The text inside these never continues a word: a line break, or a nested block/hidden element. */
function endsInlineRun(el: Element): boolean {
  if (el.tagName === 'BR') return true;
  const display = getComputedStyle(el).display;
  return !(display.startsWith('inline') || display.startsWith('ruby') || display === 'contents');
}

/**
 * Extracts the text run to look up from the text node at `offset` within it
 * (as returned by `document.caretRangeFromPoint`), or `null` if there's
 * nothing lookup-worthy there — not a text node, inside furigana, or an
 * out-of-range offset.
 *
 * The run continues into the following text nodes of the same line of
 * inline content, up to `maxAhead` characters past the cursor: a word is
 * often split across elements (`<a><span>日本</span>語</a>`, a link that
 * ends mid-phrase, ruby bases separated by `<rt>`), and reading only the
 * hovered node would cut it off. It stops at a line break or a block
 * boundary, and skips furigana.
 */
export function extractTextRun(node: Node, offset: number, maxAhead = Number.POSITIVE_INFINITY): TextRun | null {
  if (node.nodeType !== Node.TEXT_NODE) return null;
  if (isInsideRubyText(node)) return null;
  let text = node.textContent ?? '';
  if (offset < 0 || offset > text.length) return null;

  const root = node.ownerDocument?.body;
  if (!root) return { text, cursorIndex: offset };
  const walker = node.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (candidate) =>
      candidate.nodeType === Node.ELEMENT_NODE && (candidate as Element).tagName === 'RT'
        ? NodeFilter.FILTER_REJECT // skip the furigana subtree, keep going after it
        : NodeFilter.FILTER_ACCEPT,
  });
  walker.currentNode = node;
  // Text that belongs to a different block (e.g. after the start node's own
  // <p> closes inside a wrapping <div>) is not part of this run either.
  const startBlock = closestRunBoundary(node);
  while (text.length - offset < maxAhead) {
    const next = walker.nextNode();
    if (!next) break;
    if (next.nodeType === Node.ELEMENT_NODE) {
      if (endsInlineRun(next as Element)) break;
      continue;
    }
    if (closestRunBoundary(next) !== startBlock) break;
    text += next.textContent ?? '';
  }
  return { text, cursorIndex: offset };
}

/** The nearest ancestor that bounds a run of inline content (a block, or the body). */
function closestRunBoundary(node: Node): Element | null {
  let el = node.parentElement;
  while (el && el !== el.ownerDocument.body && !endsInlineRun(el)) el = el.parentElement;
  return el;
}

/** Bounding box of one character of `node`, in viewport coordinates. */
export type CharRectFn = (node: Text, index: number) => DOMRect | null;

export const charRect: CharRectFn = (node, index) => {
  const range = node.ownerDocument.createRange();
  range.setStart(node, index);
  range.setEnd(node, index + 1);
  return range.getBoundingClientRect();
};

/**
 * `caretRangeFromPoint` returns the nearest caret *position*, not the
 * character under the point: over the right half of a glyph the caret lands
 * after it. Taken as-is, the lookup then starts one character too far - and
 * for the last character of a text node (every one-kanji link, the last
 * kanji of any link) there is nothing left to look up at all. This returns
 * the index of the character actually under (`x`, `y`).
 */
export function characterIndexAtPoint(node: Text, caretOffset: number, x: number, y: number, rectOf: CharRectFn = charRect): number {
  const contains = (index: number): boolean => {
    if (index < 0 || index >= node.length) return false;
    const rect = rectOf(node, index);
    return !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  };
  if (!contains(caretOffset) && contains(caretOffset - 1)) return caretOffset - 1;
  return caretOffset;
}

const INTERACTIVE_SELECTOR = 'a, button, input, textarea, select, [contenteditable], [role="button"], [role="link"]';

/**
 * True if `target` is, or sits inside, a native-interactive element. Used to
 * make sure "click a matched word to pin the dictionary popup" never
 * hijacks a click that was actually meant for a link, button, or form field
 * the matched Japanese text happens to be inside of.
 */
export function isInteractiveElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(INTERACTIVE_SELECTOR) !== null;
}
