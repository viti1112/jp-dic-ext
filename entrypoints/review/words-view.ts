import { requestAllSrsCards, requestDeleteSrsCard } from '@/utils/messaging.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { speakJapanese } from '@/utils/tts.ts';
import { pluralWords } from './practice-view.ts';
import { contentRoot, escapeHtml, renderErrorBanner } from './view-utils.ts';

/** "My words": every added word, kept until the user deletes it. */
export async function showWordList(isCurrent: () => boolean, onCountChange: (count: number) => void): Promise<void> {
  const loaded = await requestAllSrsCards();
  if (!isCurrent()) return;
  if (loaded === null) {
    contentRoot().innerHTML = `<div class="card"><div class="empty-state">Couldn’t load your word list — try reloading the page.</div></div>`;
    return;
  }
  let cards: SrsCard[] = loaded;

  function render(): void {
    onCountChange(cards.length);
    const content = contentRoot();
    if (cards.length === 0) {
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">Your list is empty. Hover over a word on any page and press “+ SRS” to add it.</div>
        </div>
      `;
      return;
    }
    content.innerHTML = `
      <div class="list-header">
        <span class="progress">${cards.length} ${pluralWords(cards.length)}</span>
        <a class="reveal-btn" href="#practice">Practice all</a>
      </div>
      <ul class="word-list">
        ${cards
          .map(
            (card) => `
          <li class="word-row" data-id="${card.id}">
            <div class="word-main">
              <span class="word-headword">${escapeHtml(card.headword)}</span>
              <span class="word-reading">${escapeHtml(card.reading)}</span>
              <div class="word-glosses">${escapeHtml(card.glosses)}</div>
            </div>
            <button type="button" class="speak-btn" data-action="speak" title="Listen">\u{1F50A}</button>
            <button type="button" class="delete-btn" data-action="delete">Delete</button>
          </li>`,
          )
          .join('')}
      </ul>
    `;
    for (const row of content.querySelectorAll<HTMLLIElement>('.word-row')) {
      const card = cards.find((c) => c.id === Number(row.dataset.id))!;
      row.querySelector<HTMLButtonElement>('[data-action="speak"]')!.addEventListener('click', () => {
        speakJapanese(card.reading || card.headword);
      });
      const deleteButton = row.querySelector<HTMLButtonElement>('[data-action="delete"]')!;
      deleteButton.addEventListener('click', () => void onDelete(card, deleteButton));
    }
  }

  // Two clicks: the first asks "Delete?", the second deletes - a
  // word and its review history can't be brought back once it's gone.
  async function onDelete(card: SrsCard, button: HTMLButtonElement): Promise<void> {
    if (button.dataset.confirming !== 'true') {
      button.dataset.confirming = 'true';
      button.textContent = 'Delete?';
      setTimeout(() => {
        if (!button.isConnected) return;
        button.dataset.confirming = 'false';
        button.textContent = 'Delete';
      }, 4000);
      return;
    }
    button.disabled = true;
    const deleted = await requestDeleteSrsCard(card.id);
    if (!deleted) {
      button.disabled = false;
      renderErrorBanner(`Couldn’t delete “${card.headword}” — please try again.`);
      return;
    }
    cards = cards.filter((c) => c.id !== card.id);
    render();
  }

  render();
}
