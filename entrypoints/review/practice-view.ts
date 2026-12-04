import { requestAllSrsCards } from '@/utils/messaging.ts';
import { answer, isRoundOver, startRound, type PracticeRound } from '@/utils/srs/practice.ts';
import { bindSpeak, contentRoot, flashcardHtml } from './view-utils.ts';

/** Free practice over every word in the list - repeatable as often as wanted, never touches the SRS schedule. */
export async function showPractice(isCurrent: () => boolean): Promise<void> {
  const cards = await requestAllSrsCards();
  if (!isCurrent()) return;
  if (cards === null) {
    contentRoot().innerHTML = `<div class="card"><div class="empty-state">Couldn’t load your word list — try reloading the page.</div></div>`;
    return;
  }
  if (cards.length === 0) {
    contentRoot().innerHTML = `
      <div class="card">
        <div class="empty-state">Your list is empty. Hover over a word on any page and press “+ SRS” to add it.</div>
      </div>
    `;
    return;
  }

  let round: PracticeRound = startRound(cards);
  let revealed = false;

  function render(): void {
    const content = contentRoot();
    if (isRoundOver(round)) {
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">Round complete — you remembered all ${round.total} ${pluralWords(round.total)}.</div>
          <div class="button-row">
            <button type="button" class="reveal-btn" id="again-round">Go again</button>
            <a class="secondary-btn" href="#words">Back to the list</a>
          </div>
        </div>
      `;
      content.querySelector<HTMLButtonElement>('#again-round')!.addEventListener('click', () => {
        round = startRound(cards!);
        revealed = false;
        render();
      });
      return;
    }
    const card = round.queue[0]!;
    content.innerHTML = `
      <div class="progress">${round.remembered} of ${round.total} remembered · free practice, your review schedule isn’t affected</div>
      <div class="card">
        ${flashcardHtml(card, revealed)}
        ${
          revealed
            ? `<div class="rate-row">
                 <button class="practice-btn" type="button" data-remembered="false">Forgot</button>
                 <button class="practice-btn" type="button" data-remembered="true">Remembered</button>
               </div>`
            : `<button class="reveal-btn" type="button" id="reveal">Show answer</button>`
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
    for (const button of content.querySelectorAll<HTMLButtonElement>('.practice-btn')) {
      button.addEventListener('click', () => {
        round = answer(round, button.dataset.remembered === 'true');
        revealed = false;
        render();
      });
    }
  }

  render();
}

/** "word" or "words" for a count. */
export function pluralWords(n: number): string {
  return n === 1 ? 'word' : 'words';
}
