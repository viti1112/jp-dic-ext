import { requestAllSrsCards, requestDueSrsCards, requestRandomGlosses, requestReviewSrsCard } from '@/utils/messaging.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { clearQuizKeys, renderQuizCard } from './quiz-card.ts';
import { contentRoot, renderErrorBanner } from './view-utils.ts';

const BATCH_SIZE = 20;
/** Random dictionary meanings fetched once per session, for wrong answers when the word list is short. */
export const EXTRA_GLOSSES = 12;

/**
 * The scheduled (SM-2) review of whatever is due now, as multiple choice:
 * a right answer counts as "good", a wrong one as "again" - which also
 * brings the word back later in this same session.
 */
export async function showDueReview(isCurrent: () => boolean): Promise<void> {
  const [due, allCards, extraGlosses] = await Promise.all([
    requestDueSrsCards(BATCH_SIZE),
    requestAllSrsCards(),
    requestRandomGlosses(EXTRA_GLOSSES),
  ]);
  let queue: SrsCard[] = due;
  const everyCard = allCards ?? due;

  function render(): void {
    if (!isCurrent()) return; // the user switched tabs while a request was in flight
    const card = queue[0];
    if (!card) {
      clearQuizKeys();
      contentRoot().innerHTML = `
        <div class="card">
          <div class="empty-state">All done for today — no more cards are due.</div>
          <div class="button-row">
            <a class="reveal-btn" href="#practice">Practice all words</a>
            <a class="secondary-btn" href="#words">My words</a>
          </div>
        </div>
      `;
      return;
    }
    renderQuizCard({
      card,
      allCards: everyCard,
      extraGlosses,
      progressText: `${queue.length} left`,
      onDone: (correct) => void rate(card, correct),
    });
  }

  async function rate(card: SrsCard, correct: boolean): Promise<void> {
    const reviewed = await requestReviewSrsCard(card.id, correct ? 'good' : 'again');
    if (!reviewed) {
      // Couldn't save: ask the same word again rather than silently skipping it.
      render();
      renderErrorBanner('Couldn’t save your answer — please try again.');
      return;
    }
    const [, ...rest] = queue;
    queue = correct ? rest : [...rest, reviewed];
    if (queue.length === 0) queue = await requestDueSrsCards(BATCH_SIZE);
    render();
  }

  render();
}
