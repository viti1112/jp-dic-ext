import { describe, expect, it } from 'vitest';
import { answer, isRoundOver, startRound } from './practice.ts';
import type { SrsCard } from './types.ts';

const card = (id: number): SrsCard => ({
  id,
  entryId: id,
  headword: `w${id}`,
  reading: '',
  glosses: '',
  easeFactor: 2.5,
  intervalDays: 0,
  repetitions: 0,
  dueAt: 0,
  lastReviewedAt: null,
});

const inOrder = () => 0.999; // Fisher-Yates with random→~1 keeps the original order

describe('practice round', () => {
  it('starts with every card and nothing remembered, without mutating the input', () => {
    const cards = [card(1), card(2), card(3)];
    const round = startRound(cards, () => 0);
    expect(round.total).toBe(3);
    expect(round.remembered).toBe(0);
    expect([...round.queue].map((c) => c.id).sort()).toEqual([1, 2, 3]);
    expect(cards.map((c) => c.id)).toEqual([1, 2, 3]);
  });

  it('a remembered card leaves the round', () => {
    const round = answer(startRound([card(1), card(2)], inOrder), true);
    expect(round.queue.map((c) => c.id)).toEqual([2]);
    expect(round.remembered).toBe(1);
  });

  it('a forgotten card goes to the back and comes up again', () => {
    const round = answer(startRound([card(1), card(2)], inOrder), false);
    expect(round.queue.map((c) => c.id)).toEqual([2, 1]);
    expect(round.remembered).toBe(0);
  });

  it('the round is over only once every card has been remembered', () => {
    let round = startRound([card(1)], inOrder);
    round = answer(round, false);
    expect(isRoundOver(round)).toBe(false);
    round = answer(round, true);
    expect(isRoundOver(round)).toBe(true);
    expect(answer(round, true)).toBe(round); // answering past the end is a no-op
  });

  it('an empty word list is an empty, finished round', () => {
    expect(isRoundOver(startRound([]))).toBe(true);
  });
});
