import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '../dictionary/types.ts';
import { grammarSummary, posLabel } from './pos.ts';

function entry(...pos: string[][]): DictionaryEntry {
  return { id: 1, kanji: [], readings: ['x'], priority: [], senses: pos.map((p) => ({ pos: p, glosses: ['x'] })) };
}

describe('posLabel', () => {
  it('turns JMdict codes into plain words, godan endings included, and passes unknown codes through', () => {
    expect(posLabel('adj-na')).toBe('na-adjective');
    expect(posLabel('vt')).toBe('transitive');
    expect(posLabel('v5m')).toBe('godan verb (む)');
    expect(posLabel('v2a-s')).toBe('v2a-s');
  });
});

describe('grammarSummary', () => {
  it('describes a godan transitive verb', () => {
    expect(grammarSummary(entry(['v5m', 'vt']))).toEqual({
      kind: 'Verb',
      group: expect.stringMatching(/^Group 1 \(godan\) - ends in む/),
      transitivity: 'Transitive - acts on an object marked with を',
      notes: [],
    });
  });

  it('names ichidan, kuru, suru and the irregular godan verbs', () => {
    expect(grammarSummary(entry(['v1', 'vi'])).group).toMatch(/Group 2/);
    expect(grammarSummary(entry(['v1', 'vi'])).transitivity).toMatch(/^Intransitive/);
    expect(grammarSummary(entry(['vk'])).group).toMatch(/来る/);
    expect(grammarSummary(entry(['vs-i'])).group).toMatch(/する/);
    expect(grammarSummary(entry(['v5k-s'])).group).toMatch(/行って/);
    expect(grammarSummary(entry(['v5r-i'])).group).toMatch(/ない/);
    expect(grammarSummary(entry(['v5r', 'vt'], ['vi'])).transitivity).toBe('Both transitive and intransitive');
  });

  it('describes adjectives', () => {
    expect(grammarSummary(entry(['adj-i']))).toMatchObject({ kind: 'i-adjective', group: expect.stringMatching(/くない/) });
    expect(grammarSummary(entry(['adj-ix']))).toMatchObject({ kind: 'i-adjective', group: expect.stringMatching(/よい/) });
    expect(grammarSummary(entry(['adj-na', 'n']))).toMatchObject({ kind: 'na-adjective', group: expect.stringMatching(/な/) });
  });

  it('notes する-nouns, の-adjectives and と-adverbs; a plain noun has no group', () => {
    expect(grammarSummary(entry(['n', 'vs', 'vt']))).toMatchObject({ kind: 'Noun', group: null, notes: ['Becomes a verb with する'] });
    expect(grammarSummary(entry(['n', 'adj-no'])).notes).toEqual(['Takes の before a noun, like an adjective']);
    expect(grammarSummary(entry(['adv', 'adv-to']))).toMatchObject({ kind: 'Adverb', notes: ['Often followed by と'] });
    expect(grammarSummary(entry(['prt'])).kind).toBe('Particle');
    expect(grammarSummary(entry(['zzz'])).kind).toBe('Word');
  });
});
