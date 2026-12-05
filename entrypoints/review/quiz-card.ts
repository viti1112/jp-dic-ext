import { grammarSummary } from '@/utils/grammar/pos.ts';
import { requestEntry } from '@/utils/messaging.ts';
import { buildQuestion } from '@/utils/srs/quiz.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { bindSpeak, contentRoot, escapeHtml } from './view-utils.ts';

export interface QuizCardOptions {
  card: SrsCard;
  /** Every word in the user's list - the other ones supply the wrong answers. */
  allCards: readonly SrsCard[];
  /** Meanings of random dictionary words, used when the list is too short. */
  extraGlosses: readonly string[];
  progressText: string;
  /** Called when the user moves on (Next / Enter) after answering. */
  onDone: (correct: boolean) => void;
}

// One keyboard handler at a time: each card replaces the previous one's.
let activeKeyHandler: ((event: KeyboardEvent) => void) | null = null;

function setKeyHandler(handler: ((event: KeyboardEvent) => void) | null): void {
  if (activeKeyHandler) document.removeEventListener('keydown', activeKeyHandler);
  activeKeyHandler = handler;
  if (handler) document.addEventListener('keydown', handler);
}

/**
 * Fills the line revealed with the answer: what kind of word it is (“Verb ·
 * Group 1 (godan)”) and a link to its full details, opened in a new tab so
 * the review session isn't lost. Stays empty if the dictionary can't say.
 */
async function fillGrammarLine(line: HTMLDivElement, card: SrsCard): Promise<void> {
  const entry = await requestEntry(card.entryId).catch(() => null);
  if (!entry || !line.isConnected) return;
  const { kind, group } = grammarSummary(entry);
  const text = document.createElement('span');
  text.textContent = [kind, group?.split(' - ')[0]].filter(Boolean).join(' · ');
  const link = document.createElement('a');
  link.href = `#word/${card.id}`;
  link.target = '_blank';
  link.className = 'quiz-details-link';
  link.textContent = 'Grammar & forms ↗';
  line.replaceChildren(text, ' — ', link);
}

/** Stops listening for 1-4 / Enter - for when a view stops showing quiz cards. */
export function clearQuizKeys(): void {
  setKeyHandler(null);
}

/**
 * A multiple-choice flashcard: the word, and its meaning among wrong ones.
 * Picking an answer marks the right one green (and a wrong pick red),
 * reveals the reading, and shows "Next". Keys 1-4 pick, Enter goes on.
 */
export function renderQuizCard({ card, allCards, extraGlosses, progressText, onDone }: QuizCardOptions): void {
  const ownWords = allCards.filter((other) => other.id !== card.id).map((other) => other.glosses);
  const question = buildQuestion(card.glosses, ownWords, extraGlosses);
  const content = contentRoot();
  content.innerHTML = `
    <div class="progress">${escapeHtml(progressText)}</div>
    <div class="card quiz-card">
      <div class="headword"><span lang="ja">${escapeHtml(card.headword)}</span> <button type="button" class="speak-btn" data-speak title="Listen" aria-label="Listen">\u{1F50A}</button></div>
      <div class="reading quiz-reading" lang="ja" hidden>${escapeHtml(card.reading)}</div>
      <div class="quiz-grammar" hidden></div>
      <div class="quiz-prompt">What does it mean?</div>
      <div class="choices">
        ${question.options
          .map(
            (option, index) =>
              `<button type="button" class="choice-btn" data-index="${index}"><span class="choice-key">${index + 1}</span><span class="choice-text">${escapeHtml(option)}</span></button>`,
          )
          .join('')}
      </div>
      <button type="button" class="reveal-btn" id="next" hidden>Next</button>
    </div>
  `;
  bindSpeak(content, card);
  void fillGrammarLine(content.querySelector<HTMLDivElement>('.quiz-grammar')!, card);

  const buttons = [...content.querySelectorAll<HTMLButtonElement>('.choice-btn')];
  const nextButton = content.querySelector<HTMLButtonElement>('#next')!;
  let answeredCorrectly: boolean | null = null;

  function choose(index: number): void {
    if (answeredCorrectly !== null || !buttons[index]) return;
    answeredCorrectly = index === question.correctIndex;
    for (const button of buttons) button.disabled = true;
    buttons[question.correctIndex]!.classList.add('correct');
    if (!answeredCorrectly) buttons[index]!.classList.add('wrong');
    content.querySelector<HTMLDivElement>('.quiz-reading')!.hidden = false;
    content.querySelector<HTMLDivElement>('.quiz-grammar')!.hidden = false;
    content.querySelector<HTMLDivElement>('.quiz-prompt')!.textContent = answeredCorrectly ? 'Correct!' : 'Not quite — the right answer is highlighted.';
    content.querySelector<HTMLDivElement>('.quiz-prompt')!.classList.add(answeredCorrectly ? 'is-correct' : 'is-wrong');
    nextButton.hidden = false;
    nextButton.focus();
  }

  function next(): void {
    if (answeredCorrectly === null) return;
    const correct = answeredCorrectly;
    answeredCorrectly = null;
    nextButton.disabled = true;
    setKeyHandler(null);
    onDone(correct);
  }

  for (const button of buttons) button.addEventListener('click', () => choose(Number(button.dataset.index)));
  nextButton.addEventListener('click', next);
  setKeyHandler((event) => {
    if (!content.isConnected) return;
    if (answeredCorrectly === null) {
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < buttons.length) choose(index);
    } else if (event.key === 'Enter' && document.activeElement !== nextButton) {
      next(); // Enter on the focused Next button already fires its click
    }
  });
}
