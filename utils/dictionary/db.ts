import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DictionaryEntry } from './types.ts';

interface DictionarySchema extends DBSchema {
  entries: {
    key: number;
    value: DictionaryEntry;
    indexes: { kanji: string; readings: string };
  };
  /** `'version'`: hash of the last *completely* seeded dictionary/version.json; `'seedVersion'`/`'seedOffset'`: progress of a seed still underway - see `seedIfEmpty()`. */
  meta: {
    key: string;
    value: string;
  };
}

const DB_NAME = 'jp-dic-ext';
const DB_VERSION = 2;

export type DictionaryDB = IDBPDatabase<DictionarySchema>;

/** `dbName` defaults to the real extension database; tests pass a unique name per test to avoid cross-test pollution. */
export async function openDictionaryDB(dbName = DB_NAME): Promise<DictionaryDB> {
  return openDB<DictionarySchema>(dbName, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const store = db.createObjectStore('entries', { keyPath: 'id' });
        store.createIndex('kanji', 'kanji', { multiEntry: true });
        store.createIndex('readings', 'readings', { multiEntry: true });
      }
      if (oldVersion < 2) {
        db.createObjectStore('meta');
      }
    },
  });
}

/** Entries written per readwrite transaction while seeding - see `seedIfEmpty()`. */
export const SEED_CHUNK_SIZE = 5_000;

/** Marks a seed that never got a version.json to key it by - never resumed, always restarted. */
const UNKNOWN_VERSION = 'unknown';

/**
 * Bulk-loads the bundled JMdict JSON, and reloads it whenever the bundled
 * copy has actually changed - not just on first run. `versionUrl` points at
 * a tiny `version.json` (written by `scripts/jmdict/parse-jmdict.ts`
 * alongside the ~40 MB dictionary itself) holding a hash of that file;
 * checking this small file on every startup, rather than re-downloading and
 * re-hashing the full dictionary every time, is what makes "did the bundled
 * dictionary change" cheap enough to check unconditionally.
 *
 * Entries are written `chunkSize` at a time, each chunk in its own
 * transaction that also records how far the seed has got (`seedOffset`).
 * One transaction for all ~219k entries meant that if the MV3 service worker
 * was stopped mid-seed - easy on a slow machine, since nothing else keeps it
 * alive - the whole transaction rolled back and the next wake-up started
 * from zero again, possibly forever. Now an interrupted seed of the same
 * version resumes from the last committed chunk, and `meta.version` is only
 * written once every entry is in, so a partial database is never mistaken
 * for a complete one.
 *
 * `dictionaryUrl`/`versionUrl` are resolved by the caller (e.g.
 * `browser.runtime.getURL('/dictionary/jmdict-en.json')`) so this module has
 * no WXT/extension-API dependency and can be tested as plain code. Returns
 * the resulting entry count either way, so callers don't need a second
 * `count()` round-trip.
 */
export async function seedIfEmpty(
  db: DictionaryDB,
  dictionaryUrl: string,
  versionUrl: string,
  chunkSize = SEED_CHUNK_SIZE,
): Promise<number> {
  const latestVersion = await fetchBundledVersion(versionUrl);
  const existingCount = await db.count('entries');
  const storedVersion = await db.get('meta', 'version');

  // Already complete: either it's the current version, or version.json is
  // unavailable right now and an unrelated hiccup isn't a reason to reseed.
  if (existingCount > 0 && storedVersion !== undefined && (latestVersion === undefined || storedVersion === latestVersion)) {
    return existingCount;
  }

  const response = await fetch(dictionaryUrl);
  const entries: DictionaryEntry[] = await response.json();
  const seedVersion = latestVersion ?? UNKNOWN_VERSION;

  let offset = await resumableOffset(db, seedVersion);
  if (offset === 0) {
    const tx = db.transaction(['entries', 'meta'], 'readwrite');
    await tx.objectStore('entries').clear(); // drop whatever version (if any) was seeded before
    await tx.objectStore('meta').delete('version');
    await tx.objectStore('meta').put(seedVersion, 'seedVersion');
    await tx.objectStore('meta').put('0', 'seedOffset');
    await tx.done;
  }

  while (offset < entries.length) {
    const next = Math.min(offset + chunkSize, entries.length);
    const tx = db.transaction(['entries', 'meta'], 'readwrite');
    const store = tx.objectStore('entries');
    const writes: Promise<unknown>[] = entries.slice(offset, next).map((entry) => store.put(entry));
    writes.push(tx.objectStore('meta').put(String(next), 'seedOffset'));
    await Promise.all([...writes, tx.done]);
    offset = next;
  }

  const tx = db.transaction('meta', 'readwrite');
  await tx.store.put(seedVersion, 'version');
  await tx.store.delete('seedVersion');
  await tx.store.delete('seedOffset');
  await tx.done;
  return db.count('entries');
}

async function fetchBundledVersion(versionUrl: string): Promise<string | undefined> {
  try {
    const versionResponse = await fetch(versionUrl);
    return ((await versionResponse.json()) as { version?: string }).version;
  } catch {
    return undefined; // missing or unreachable - see seedIfEmpty()'s "already complete" check
  }
}

/** Where an interrupted seed of `version` left off, or 0 to start fresh (no seed in progress, a different version, or an unknown one). */
async function resumableOffset(db: DictionaryDB, version: string): Promise<number> {
  if (version === UNKNOWN_VERSION) return 0;
  const [inProgressVersion, storedOffset] = await Promise.all([db.get('meta', 'seedVersion'), db.get('meta', 'seedOffset')]);
  if (inProgressVersion !== version) return 0;
  const offset = Number(storedOffset);
  return Number.isInteger(offset) && offset > 0 ? offset : 0;
}

/** Looks up entries whose kanji or reading forms match `text` exactly. */
export async function lookupExact(db: DictionaryDB, text: string): Promise<DictionaryEntry[]> {
  const [byKanji, byReading] = await Promise.all([
    db.getAllFromIndex('entries', 'kanji', text),
    db.getAllFromIndex('entries', 'readings', text),
  ]);

  const seenIds = new Set<number>();
  const results: DictionaryEntry[] = [];
  for (const entry of [...byKanji, ...byReading]) {
    if (seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    results.push(entry);
  }
  return results;
}

/**
 * Up to `count` random entries, preferring common words (ones with JMdict
 * priority tags) - wrong answers for the multiple-choice review when the
 * user's own word list is too short to supply them. Each pick seeks to a
 * random key between the smallest and largest entry id (a single index
 * lookup), rather than walking a cursor through ~219k entries.
 */
export async function randomEntries(db: DictionaryDB, count: number, random: () => number = Math.random): Promise<DictionaryEntry[]> {
  if (count <= 0) return [];
  const store = db.transaction('entries').store;
  const [first, last] = await Promise.all([store.openKeyCursor(), store.openKeyCursor(null, 'prev')]);
  if (!first || !last) return [];
  const minKey = first.key;
  const maxKey = last.key;

  const picked = new Map<number, DictionaryEntry>();
  const maxAttempts = count * 8;
  for (let attempt = 0; attempt < maxAttempts && picked.size < count; attempt++) {
    const key = minKey + Math.floor(random() * (maxKey - minKey + 1));
    const cursor = await db.transaction('entries').store.openCursor(IDBKeyRange.lowerBound(key));
    const entry = cursor?.value;
    if (!entry || picked.has(entry.id)) continue;
    // Common words make believable wrong answers; after half the attempts,
    // take anything so a tiny dictionary (or test fixture) still yields some.
    if (entry.priority.length === 0 && attempt < maxAttempts / 2) continue;
    picked.set(entry.id, entry);
  }
  return [...picked.values()];
}
