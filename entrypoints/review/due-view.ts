import { requestDueSrsCards, requestReviewSrsCard } from '@/utils/messaging.ts';
import type { ReviewQuality, SrsCard } from '@/utils/srs/types.ts';
import { bindSpeak, contentRoot, flashcardHtml, renderErrorBanner } from './view-utils.ts';

const BATCH_SIZE = 20;

const QUALITY_LABELS: Record<ReviewQuality, string> = {
  again: 'Не помню',
  hard: 'Трудно',
  good: 'Хорошо',
  easy: 'Легко',
};

/** The scheduled (SM-2) review of whatever is due now. */
export async function showDueReview(isCurrent: () => boolean): Promise<void> {
  let queue: SrsCard[] = await requestDueSrsCards(BATCH_SIZE);
  let revealed = false;
  let rating = false; // guards against double-submitting a rating for the current card

  function render(): void {
    if (!isCurrent()) return; // the user switched tabs while a request was in flight
    const content = contentRoot();
    const card = queue[0];
    if (!card) {
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">На сегодня всё — новых карточек к повторению нет.</div>
          <div class="button-row">
            <a class="reveal-btn" href="#practice">Повторить все слова</a>
            <a class="secondary-btn" href="#words">Мои слова</a>
          </div>
        </div>
      `;
      return;
    }
    content.innerHTML = `
      <div class="progress">Осталось: ${queue.length}</div>
      <div class="card">
        ${flashcardHtml(card, revealed)}
        ${
          revealed
            ? `<div class="rate-row">${(Object.keys(QUALITY_LABELS) as ReviewQuality[])
                .map((q) => `<button class="rate-btn" type="button" data-quality="${q}">${QUALITY_LABELS[q]}</button>`)
                .join('')}</div>`
            : `<button class="reveal-btn" type="button" id="reveal">Показать ответ</button>`
        }
      </div>
    `;
    bindSpeak(content, card);
    if (!revealed) {
      content.querySelector<HTMLButtonElement>('#reveal')!.addEventListener('click', () => {
        revealed = true;
        render();
      });
      return;
    }
    const buttons = content.querySelectorAll<HTMLButtonElement>('.rate-btn');
    for (const button of buttons) {
      button.addEventListener('click', () => {
        // Guards both a fast double-click on one button and a click on a
        // second button before the first's round-trip resolves.
        if (rating) return;
        rating = true;
        for (const b of buttons) b.disabled = true;
        void rate(card, button.dataset.quality as ReviewQuality, buttons);
      });
    }
  }

  async function rate(card: SrsCard, quality: ReviewQuality, buttons: NodeListOf<HTMLButtonElement>): Promise<void> {
    const reviewed = await requestReviewSrsCard(card.id, quality);
    rating = false;
    if (!reviewed) {
      // Couldn't save: let the user retry instead of silently advancing.
      for (const button of buttons) button.disabled = false;
      renderErrorBanner('Не удалось сохранить оценку — попробуйте ещё раз.');
      return;
    }
    const [, ...rest] = queue;
    // "Не помню" brings the word back later in this same session (as well
    // as tomorrow, per SM-2) instead of it vanishing until then.
    queue = quality === 'again' ? [...rest, reviewed] : rest;
    revealed = false;
    if (queue.length === 0) queue = await requestDueSrsCards(BATCH_SIZE);
    render();
  }

  render();
}
