import type { SrsCard } from '@/utils/srs/types.ts';
import { speakJapanese } from '@/utils/tts.ts';

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Safe both as element text and inside a quoted attribute (value="...", title="..."). */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]!);
}

export function contentRoot(): HTMLDivElement {
  return document.querySelector<HTMLDivElement>('#content')!;
}

/** Wires every `[data-speak]` button inside `root` to read `card` aloud. */
export function bindSpeak(root: ParentNode, card: SrsCard): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-speak]')) {
    button.addEventListener('click', () => speakJapanese(card.reading || card.headword));
  }
}

export function renderErrorBanner(message: string): void {
  const banner = document.createElement('div');
  banner.className = 'empty-state';
  banner.textContent = message;
  contentRoot().prepend(banner);
}

/** The headword, reading and meanings block shared by every word row; `extraHtml` goes under the meanings. */
export function wordMainHtml(card: SrsCard, extraHtml = ''): string {
  return `
    <div class="word-main">
      <a class="word-link" href="#word/${card.id}" title="Grammar, forms and examples"><span class="word-headword" lang="ja">${escapeHtml(card.headword)}</span></a>
      <span class="word-reading" lang="ja">${escapeHtml(card.reading)}</span>
      <div class="word-glosses">${escapeHtml(card.glosses)}</div>
      ${extraHtml}
    </div>`;
}

/**
 * Two-click confirmation for things that can't be undone: the first click
 * relabels the button to `confirmLabel` for a few seconds, the second one
 * goes ahead. Returns true when this click is the confirming one.
 */
export function confirmSecondClick(button: HTMLButtonElement, confirmLabel: string): boolean {
  if (button.dataset.confirming === 'true') return true;
  const label = button.textContent;
  button.dataset.confirming = 'true';
  button.textContent = confirmLabel;
  setTimeout(() => {
    if (!button.isConnected) return;
    button.dataset.confirming = 'false';
    button.textContent = label;
  }, 4000);
  return false;
}

export function loadErrorHtml(what: string): string {
  return `<div class="card"><div class="empty-state">Couldn’t load ${what} — try reloading the page.</div></div>`;
}
