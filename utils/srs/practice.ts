import type { SrsCard } from './types.ts';

/**
 * Free practice over the user's word list: unlike the scheduled review it
 * never changes a card's SRS schedule, so the same words can be gone
 * through again and again. A word you didn't remember goes to the back of
 * the round; one you did leaves the round. Immutable - every step returns
 * a new state.
 */
export interface PracticeRound {
  /** Cards still to go in this round; the first one is on screen. */
  queue: readonly SrsCard[];
  /** How many cards the round started with. */
  total: number;
  /** How many have been remembered (and left the round) so far. */
  remembered: number;
}

/** Starts a round over `cards` in random order (Fisher-Yates on a copy). */
export function startRound(cards: readonly SrsCard[], random: () => number = Math.random): PracticeRound {
  const queue = [...cards];
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const swap = queue[i]!;
    queue[i] = queue[j]!;
    queue[j] = swap;
  }
  return { queue, total: queue.length, remembered: 0 };
}

export function answer(round: PracticeRound, remembered: boolean): PracticeRound {
  const [current, ...rest] = round.queue;
  if (!current) return round;
  if (remembered) return { ...round, queue: rest, remembered: round.remembered + 1 };
  // Not remembered: back of the queue, so it comes up again this round -
  // unless it's the only one left, in which case it simply stays.
  return { ...round, queue: [...rest, current] };
}

export function isRoundOver(round: PracticeRound): boolean {
  return round.queue.length === 0;
}
