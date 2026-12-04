import { requestAllSrsCards, requestRandomGlosses, requestSrsGroups } from '@/utils/messaging.ts';
import { answer, isRoundOver, startRound, type PracticeRound } from '@/utils/srs/practice.ts';
import { EXTRA_GLOSSES } from './due-view.ts';
import { clearQuizKeys, renderQuizCard } from './quiz-card.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { contentRoot, escapeHtml, loadErrorHtml } from './view-utils.ts';

/** A group's words with its name, or null if they couldn't be loaded; `cards` is null when the group is gone. */
async function loadGroupForPractice(groupId: number): Promise<{ name: string; cards: SrsCard[] | null } | null> {
  try {
    const [groups, cards] = await Promise.all([requestSrsGroups({ op: 'list' }), requestSrsGroups({ op: 'cards', groupId })]);
    return { name: groups.find((g) => g.id === groupId)?.name ?? '', cards };
  } catch (error) {
    console.error('Loading a word group for practice failed:', error);
    return null;
  }
}

/**
 * Free practice over every word in the list, or only one group's words -
 * repeatable as often as wanted, never touches the SRS schedule.
 */
export async function showPractice(isCurrent: () => boolean, groupId: number | null = null): Promise<void> {
  let cards: SrsCard[] | null;
  let groupName = '';
  if (groupId === null) {
    cards = await requestAllSrsCards();
  } else {
    const group = await loadGroupForPractice(groupId);
    if (!isCurrent()) return;
    if (group === null) {
      contentRoot().innerHTML = loadErrorHtml('this group');
      return;
    }
    if (group.cards === null) {
      contentRoot().innerHTML = `<div class="card"><div class="empty-state">This group doesn’t exist any more.</div><a class="secondary-btn" href="#groups">Back to groups</a></div>`;
      return;
    }
    cards = group.cards;
    groupName = group.name;
  }
  if (!isCurrent()) return;
  if (cards === null) {
    contentRoot().innerHTML = loadErrorHtml('your word list');
    return;
  }
  if (cards.length === 0) {
    contentRoot().innerHTML =
      groupId === null
        ? `<div class="card"><div class="empty-state">Your list is empty. Hover over a word on any page and press “+ SRS” to add it.</div></div>`
        : `<div class="card"><div class="empty-state">“${escapeHtml(groupName)}” has no words yet.</div><a class="secondary-btn" href="#group/${groupId}">Back to the group</a></div>`;
    return;
  }
  const backHref = groupId === null ? '#words' : `#group/${groupId}`;
  const scope = groupId === null ? 'free practice' : `group “${groupName}”`;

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
            <a class="secondary-btn" href="${backHref}">Back to the list</a>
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
      progressText: `${round.remembered} of ${round.total} right · ${scope}, your review schedule isn’t affected`,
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
