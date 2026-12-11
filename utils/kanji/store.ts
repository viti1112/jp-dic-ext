import type { DictionaryEntry } from '../dictionary/types.ts';
import { kanjiIn } from './readings.ts';
import type { KanjiInfo } from './types.ts';

export type KanjiDictionary = ReadonlyMap<string, KanjiInfo>;

/** The popup shows a kanji block for at most this many characters - enough for any real compound. */
export const MAX_KANJI_PER_MATCH = 6;

function isKanjiInfo(value: unknown): value is KanjiInfo {
  if (typeof value !== 'object' || value === null) return false;
  const info = value as Record<string, unknown>;
  const strings = (list: unknown) => Array.isArray(list) && list.every((item) => typeof item === 'string');
  return (
    typeof info.literal === 'string' &&
    strings(info.on) &&
    strings(info.kun) &&
    strings(info.meanings) &&
    typeof info.strokes === 'number' &&
    (info.grade === null || typeof info.grade === 'number')
  );
}

/** Loads the bundled KANJIDIC2 extract (`{ "読": KanjiInfo, ... }`); malformed records are skipped, not fatal. */
export async function loadKanjiDictionary(url: string, fetchFn: typeof fetch = fetch): Promise<KanjiDictionary> {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`Kanji data request failed: ${response.status}`);
  const raw: unknown = await response.json();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Kanji data is not an object');
  const dictionary = new Map<string, KanjiInfo>();
  for (const [literal, info] of Object.entries(raw)) {
    if (isKanjiInfo(info) && info.literal === literal) dictionary.set(literal, info);
  }
  return dictionary;
}

/**
 * The kanji of the entries' headwords (as the popup shows them), first-seen
 * order, with the data we have for them. Capped per entry, not overall, so a
 * homograph's later entries still get their kanji.
 */
export function kanjiForEntries(entries: readonly DictionaryEntry[], dictionary: KanjiDictionary): KanjiInfo[] {
  const byLiteral = new Map<string, KanjiInfo>();
  for (const entry of entries) {
    for (const info of kanjiForText(entry.kanji[0] ?? '', dictionary)) byLiteral.set(info.literal, info);
  }
  return [...byLiteral.values()];
}

/** The kanji in `text` we have data for, first-seen order. */
export function kanjiForText(text: string, dictionary: KanjiDictionary): KanjiInfo[] {
  return kanjiIn(text)
    .map((char) => dictionary.get(char))
    .filter((info): info is KanjiInfo => info !== undefined)
    .slice(0, MAX_KANJI_PER_MATCH);
}
