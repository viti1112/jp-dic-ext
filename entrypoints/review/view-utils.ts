import type { SrsCard } from '@/utils/srs/types.ts';
import { speakJapanese } from '@/utils/tts.ts';

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

export function contentRoot(): HTMLDivElement {
  return document.querySelector<HTMLDivElement>('#content')!;
}

/** The headword (+ reading and meaning once revealed) - shared by the scheduled review and free practice. */
export function flashcardHtml(card: SrsCard, revealed: boolean): string {
  return `
    <div class="headword">${escapeHtml(card.headword)} <button type="button" class="speak-btn" data-speak title="Озвучить">\u{1F50A}</button></div>
    ${revealed ? `<div class="reading">${escapeHtml(card.reading)}</div>` : ''}
    ${revealed ? `<div class="glosses">${escapeHtml(card.glosses)}</div>` : ''}
  `;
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
