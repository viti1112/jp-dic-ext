/** How many answers each multiple-choice question offers. */
export const CHOICES_PER_QUESTION = 4;

/** The first few meanings of a gloss string ("a; b; c; d; e" → "a; b; c") - short enough for an answer button. */
export function shortGloss(glosses: string, maxParts = 3): string {
  return glosses
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, maxParts)
    .join('; ');
}

export interface Question {
  /** Answer texts in display order; exactly one is right. */
  options: string[];
  correctIndex: number;
}

/**
 * One multiple-choice question: the right meaning plus up to
 * `CHOICES_PER_QUESTION - 1` wrong ones, shuffled. Wrong answers come from
 * the user's own other words first (`ownWords`, more instructive to tell
 * apart) and only then from `extraWords` (random dictionary words), each
 * pool in random order. A wrong answer that reads the same as the right one
 * (or as another wrong one) is skipped, so exactly one button is correct.
 */
export function buildQuestion(
  correctGlosses: string,
  ownWords: readonly string[],
  extraWords: readonly string[] = [],
  random: () => number = Math.random,
): Question {
  const correct = shortGloss(correctGlosses);
  const seen = new Set([correct.toLowerCase()]);
  const wrong: string[] = [];
  for (const candidate of [...shuffle(ownWords, random), ...shuffle(extraWords, random)]) {
    if (wrong.length >= CHOICES_PER_QUESTION - 1) break;
    const text = shortGloss(candidate);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    wrong.push(text);
  }
  const options = shuffle([correct, ...wrong], random);
  return { options, correctIndex: options.indexOf(correct) };
}

/** Fisher-Yates on a copy. */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = swap;
  }
  return copy;
}
