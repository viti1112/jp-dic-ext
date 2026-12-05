import { deinflect, tagsMatch } from '../deinflect/deinflect.ts';
import { toHiragana } from '../kanji/readings.ts';
import type { DictionaryDB } from './db.ts';
import { lookupExact } from './db.ts';
import { sortByFrequency } from './frequency.ts';
import type { KanjiInfo } from '../kanji/types.ts';
import type { DictionaryEntry } from './types.ts';

export interface LookupMatch {
  /** The substring of the input text that was matched (before deinflection). */
  matchedText: string;
  /** Deinflection chain that reaches `entries[0]` (the top-ranked entry), e.g. ["past", "negative"]; empty if `matchedText` was already a dictionary form. */
  reasons: string[];
  /** Matching dictionary entries, most-common first. */
  entries: DictionaryEntry[];
  /** On/kun readings and meanings of the headwords' kanji (KANJIDIC2); absent when that data couldn't be loaded. */
  kanji?: KanjiInfo[];
}

/** No dictionary form is anywhere near this long; also the window the content script trims text down to before it ever crosses the messaging boundary (see `entrypoints/content.ts`). */
export const MAX_LOOKUP_LENGTH = 20;

/** How many homograph entries a match carries at most - the popup (`components/lookup-popup.ts`) only ever renders this many, so there's no point cloning more of them across the messaging boundary on every hover. */
export const MAX_MATCHED_ENTRIES = 3;

/** Memoized `lookupExact` for one `lookupAtCursor` call - different substrings often deinflect to the same dictionary-form candidate. */
type ExactLookup = (term: string) => Promise<DictionaryEntry[]>;

function memoizedLookup(db: DictionaryDB): ExactLookup {
  const cache = new Map<string, Promise<DictionaryEntry[]>>();
  return (term) => {
    let pending = cache.get(term);
    if (!pending) {
      pending = lookupExact(db, term);
      cache.set(term, pending);
    }
    return pending;
  };
}

/**
 * Longest-match lookup: Japanese has no spaces between words, so starting at
 * `cursorIndex`, this tries substrings of decreasing length and returns the
 * longest one that deinflects to a real dictionary entry — never settling
 * for a short accidental match (e.g. a single kanji) when a longer
 * conjugated word is actually there.
 *
 * Every length is queried concurrently rather than one after another: a
 * typical match is only 2-4 characters long, so walking down from 20 one
 * length at a time ended up issuing nearly every query anyway, just as ~20
 * sequential IndexedDB round-trips per hover instead of one batch.
 */
export async function lookupAtCursor(
  db: DictionaryDB,
  text: string,
  cursorIndex: number,
  maxLength = MAX_LOOKUP_LENGTH,
): Promise<LookupMatch | null> {
  const upperBound = Math.min(maxLength, text.length - cursorIndex);
  if (upperBound < 1) return null;

  const lookup = memoizedLookup(db);
  const substrings = Array.from({ length: upperBound }, (_, i) => text.slice(cursorIndex, cursorIndex + upperBound - i));
  const matches = await Promise.all(substrings.map((substring) => matchWithKanaFallback(lookup, substring)));

  const longest = matches.findIndex((match) => match !== null);
  if (longest === -1) return null;
  return { matchedText: substrings[longest]!, ...matches[longest]! };
}

type SubstringMatch = { reasons: string[]; entries: DictionaryEntry[] };

/**
 * Katakana is also looked up as hiragana: on readings are written in
 * katakana (ボウ on a kanji page), but the words they stand for are in the
 * dictionary under hiragana (ぼう -> 棒, 帽). What's written exactly as
 * hovered stays first (a loanword like ボウ "bow"), the hiragana words fill
 * the remaining places.
 */
async function matchWithKanaFallback(lookup: ExactLookup, substring: string): Promise<SubstringMatch | null> {
  const hiragana = toHiragana(substring);
  const [exact, converted] = await Promise.all([
    matchSubstring(lookup, substring),
    hiragana === substring ? Promise.resolve(null) : matchSubstring(lookup, hiragana),
  ]);
  if (!exact || !converted) return exact ?? converted;
  const exactIds = new Set(exact.entries.map((entry) => entry.id));
  const entries = [...exact.entries, ...converted.entries.filter((entry) => !exactIds.has(entry.id))].slice(0, MAX_MATCHED_ENTRIES);
  return { reasons: exact.reasons, entries };
}

/** `list` with `form` moved to the front, or `list` itself if it's already there or absent. */
function withFirst(list: string[], form: string): string[] {
  const index = list.indexOf(form);
  return index > 0 ? [form, ...list.slice(0, index), ...list.slice(index + 1)] : list;
}

/**
 * The entry as it should be shown for this lookup: JMdict's first spelling
 * isn't always the one on the page (ボー/ボウ, にほん/にっぽん, 嗅ぐ/臭ぐ),
 * and every display - popup, kanji readings, Anki, SRS - uses the first one.
 * A copy, never the stored entry.
 */
function preferMatchedForm(entry: DictionaryEntry, term: string): DictionaryEntry {
  const kanji = withFirst(entry.kanji, term);
  const readings = withFirst(entry.readings, term);
  return kanji === entry.kanji && readings === entry.readings ? entry : { ...entry, kanji, readings };
}

async function matchSubstring(
  lookup: ExactLookup,
  substring: string,
): Promise<SubstringMatch | null> {
  const candidates = deinflect(substring);
  const candidateEntries = await Promise.all(candidates.map((candidate) => lookup(candidate.term)));

  // Each entry keeps the reasons of the (first, i.e. shallowest) candidate
  // that matched it, so the reported chain can follow whichever entry ends
  // up ranked first - not just whichever candidate happened to match first.
  const reasonsByEntryId = new Map<number, string[]>();
  const matchedEntries: DictionaryEntry[] = [];
  candidates.forEach((candidate, i) => {
    for (const entry of candidateEntries[i]!) {
      if (reasonsByEntryId.has(entry.id)) continue;
      const entryTags = entry.senses.flatMap((sense) => sense.pos);
      if (!tagsMatch(candidate.tags, entryTags)) continue;

      reasonsByEntryId.set(entry.id, candidate.reasons);
      matchedEntries.push(preferMatchedForm(entry, candidate.term));
    }
  });

  if (matchedEntries.length === 0) return null;
  const entries = sortByFrequency(matchedEntries).slice(0, MAX_MATCHED_ENTRIES);
  return { reasons: reasonsByEntryId.get(entries[0]!.id) ?? [], entries };
}
