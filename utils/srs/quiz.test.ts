import { describe, expect, it } from 'vitest';
import { buildQuestion, CHOICES_PER_QUESTION, shortGloss } from './quiz.ts';

describe('shortGloss', () => {
  it('keeps only the first few meanings', () => {
    expect(shortGloss('a; b; c; d; e')).toBe('a; b; c');
  });

  it('trims and drops empty parts', () => {
    expect(shortGloss(' cat ;; ')).toBe('cat');
  });
});

describe('buildQuestion', () => {
  it('offers the right answer among CHOICES_PER_QUESTION options', () => {
    const q = buildQuestion('cat', ['dog', 'bird', 'fish', 'horse', 'cow']);
    expect(q.options).toHaveLength(CHOICES_PER_QUESTION);
    expect(q.options[q.correctIndex]).toBe('cat');
    expect(new Set(q.options).size).toBe(CHOICES_PER_QUESTION);
  });

  it('never includes a wrong answer that reads the same as the right one', () => {
    const q = buildQuestion('cat', ['Cat', 'cat', 'dog', 'dog', 'bird']);
    expect(q.options.filter((o) => o.toLowerCase() === 'cat')).toHaveLength(1);
    expect(q.options.sort()).toEqual(['bird', 'cat', 'dog']);
  });

  it('shortens long glosses on every button', () => {
    const q = buildQuestion('to read; to recite; to chant; to count', ['a; b; c; d']);
    expect(q.options).toContain('to read; to recite; to chant');
    expect(q.options).toContain('a; b; c');
  });

  it('still works with no wrong answers available (a single option)', () => {
    const q = buildQuestion('cat', []);
    expect(q).toEqual({ options: ['cat'], correctIndex: 0 });
  });

  it("prefers the user's own words and tops up from extra words only when needed", () => {
    const q = buildQuestion('cat', ['dog', 'bird', 'fish'], ['tree', 'stone']);
    expect(q.options.sort()).toEqual(['bird', 'cat', 'dog', 'fish']);
    const topped = buildQuestion('cat', ['dog'], ['tree', 'stone']);
    expect(topped.options.sort()).toEqual(['cat', 'dog', 'stone', 'tree']);
  });

  it('places the right answer at different positions, not always first', () => {
    const positions = new Set<number>();
    for (let i = 0; i < 40; i++) positions.add(buildQuestion('cat', ['dog', 'bird', 'fish']).correctIndex);
    expect(positions.size).toBeGreaterThan(1);
  });
});
