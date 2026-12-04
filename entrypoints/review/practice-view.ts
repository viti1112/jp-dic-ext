import { requestAllSrsCards, requestRandomGlosses } from '@/utils/messaging.ts';
import { answer, isRoundOver, startRound, type PracticeRound } from '@/utils/srs/practice.ts';
import { EXTRA_GLOSSES } from './due-view.ts';
import { clearQuizKeys, renderQuizCard } from './quiz-card.ts';
import { contentRoot } from './view-utils.ts';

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

  const extraGlosses = await requestRandomGlosses(EXTRA_GLOSSES);
  if (!isCurrent()) return;
  let round: PracticeRound = startRound(cards);

  function render(): void {
    if (!isCurrent()) return;
    if (isRoundOver(round)) {
      clearQuizKeys();
      const content = contentRoot();
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">Round complete — you got all ${round.total} ${pluralWords(round.total)} right.</div>
          <div class="button-row">
            <button type="button" class="reveal-btn" id="again-round">Go again</button>
            <a class="secondary-btn" href="#words">Back to the list</a>
          </div>
        </div>
      `;
      content.querySelector<HTMLButtonElement>('#again-round')!.addEventListener('click', () => {
        round = startRound(cards!);
        render();
      });
      return;
    }
    renderQuizCard({
      card: round.queue[0]!,
      allCards: cards!,
      extraGlosses,
      progressText: `${round.remembered} of ${round.total} right · free practice, your review schedule isn’t affected`,
      onDone: (correct) => {
        round = answer(round, correct);
        render();
      },
    });
  }

  render();
}

/** "word" or "words" for a count. */
export function pluralWords(n: number): string {
  return n === 1 ? 'word' : 'words';
}
