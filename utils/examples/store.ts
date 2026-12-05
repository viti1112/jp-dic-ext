import type { ExampleSentence, ExamplesFile } from './types.ts';

/** Words with more sentences than this get the first few; the popup shows fewer still. */
export const MAX_EXAMPLES_PER_WORD = 10;

export type ExamplesIndex = ReadonlyMap<number, readonly unknown[]>;

/** Loads the bundled Tatoeba sentences (`examples.json`); tuples are checked when read, in examplesFor(). */
export async function loadExamples(url: string, fetchFn: typeof fetch = fetch): Promise<ExamplesIndex> {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`Example sentences request failed: ${response.status}`);
  const raw: unknown = await response.json();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Example sentences file is not an object');
  const index = new Map<number, readonly unknown[]>();
  for (const [id, list] of Object.entries(raw as ExamplesFile)) {
    if (Array.isArray(list)) index.set(Number(id), list);
  }
  return index;
}

function toSentence(tuple: unknown): ExampleSentence | null {
  if (!Array.isArray(tuple) || tuple.length !== 5) return null;
  const [senseIndex, tatoebaId, form, japanese, english] = tuple as unknown[];
  if (typeof senseIndex !== 'number' || typeof tatoebaId !== 'number') return null;
  if (typeof form !== 'string' || typeof japanese !== 'string' || typeof english !== 'string') return null;
  return { senseIndex, tatoebaId, form, japanese, english };
}

/** Up to `limit` example sentences for a dictionary entry, in sense order; malformed records are skipped. */
export function examplesFor(index: ExamplesIndex, entryId: number, limit = MAX_EXAMPLES_PER_WORD): ExampleSentence[] {
  return (index.get(entryId) ?? [])
    .map(toSentence)
    .filter((sentence): sentence is ExampleSentence => sentence !== null)
    .slice(0, Math.max(0, Math.min(limit, MAX_EXAMPLES_PER_WORD)));
}

/** The sentence split around the first place the word appears in it, for highlighting. */
export function splitAroundForm(sentence: ExampleSentence): { before: string; word: string; after: string } {
  const at = sentence.japanese.indexOf(sentence.form);
  if (at < 0 || !sentence.form) return { before: sentence.japanese, word: '', after: '' };
  return {
    before: sentence.japanese.slice(0, at),
    word: sentence.form,
    after: sentence.japanese.slice(at + sentence.form.length),
  };
}
