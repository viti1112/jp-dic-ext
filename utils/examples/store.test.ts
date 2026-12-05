import { describe, expect, it, vi } from 'vitest';
import { examplesFor, loadExamples, MAX_EXAMPLES_PER_WORD, splitAroundForm } from './store.ts';

function jsonResponse(body: unknown, ok = true): typeof fetch {
  return vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }) as Response);
}

const FILE = {
  1: [
    [0, 100, '読みました', '本を読みました。', 'I read a book.'],
    [1, 200, '読む', '心を読む。', 'To read minds.'],
    ['bad'],
  ],
  2: 'not a list',
};

describe('loadExamples / examplesFor', () => {
  it('gives a word’s sentences in order, skipping broken records and missing words', async () => {
    const index = await loadExamples('/e.json', jsonResponse(FILE));
    expect(examplesFor(index, 1)).toEqual([
      { senseIndex: 0, tatoebaId: 100, form: '読みました', japanese: '本を読みました。', english: 'I read a book.' },
      { senseIndex: 1, tatoebaId: 200, form: '読む', japanese: '心を読む。', english: 'To read minds.' },
    ]);
    expect(examplesFor(index, 1, 1)).toHaveLength(1);
    expect(examplesFor(index, 2)).toEqual([]);
    expect(examplesFor(index, 3)).toEqual([]);
  });

  it('caps the count', async () => {
    const many = Array.from({ length: 20 }, (_, i) => [0, i, 'a', 'a', 'a']);
    const index = await loadExamples('/e.json', jsonResponse({ 1: many }));
    expect(examplesFor(index, 1, 999)).toHaveLength(MAX_EXAMPLES_PER_WORD);
    expect(examplesFor(index, 1, -5)).toEqual([]);
  });

  it('fails on a bad response or a non-object body', async () => {
    await expect(loadExamples('/e.json', jsonResponse({}, false))).rejects.toThrow('500');
    await expect(loadExamples('/e.json', jsonResponse([]))).rejects.toThrow('not an object');
  });
});

describe('splitAroundForm', () => {
  const sentence = { senseIndex: 0, tatoebaId: 1, form: '読みました', japanese: '本を読みました。', english: '' };

  it('splits the sentence around the word', () => {
    expect(splitAroundForm(sentence)).toEqual({ before: '本を', word: '読みました', after: '。' });
  });

  it('leaves the sentence whole when the word isn’t in it', () => {
    expect(splitAroundForm({ ...sentence, form: '書く' })).toEqual({ before: '本を読みました。', word: '', after: '' });
  });
});
