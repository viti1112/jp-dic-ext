import type { SrsDB } from './db.ts';
import { MAX_GROUP_NAME_LENGTH, normalizeGroupName } from './groups.ts';
import type { NewSrsCard, SrsCard, SrsGroup } from './types.ts';

/**
 * Backup and restore of the user's saved words and groups, as one JSON file.
 * Everything lives only in this extension's IndexedDB, which the browser
 * deletes with the extension - a backup file is the only way to keep the
 * list across a reinstall or move it to another browser.
 */

export const BACKUP_APP = 'KanjiFlow';
export const BACKUP_FORMAT = 1;
export const MAX_BACKUP_CARDS = 100_000;
export const MAX_BACKUP_GROUPS = 1_000;
const MAX_TEXT = 2_000;

export interface SrsBackup {
  app: typeof BACKUP_APP;
  format: typeof BACKUP_FORMAT;
  exportedAt: number;
  cards: SrsCard[];
  groups: SrsGroup[];
}

export type ImportFailure = 'not-a-backup' | 'invalid' | 'too-large' | 'failed';

export type ImportResult =
  | { ok: true; addedWords: number; updatedWords: number; addedGroups: number }
  | { ok: false; reason: ImportFailure };

export async function exportSrsData(db: SrsDB, now = Date.now()): Promise<SrsBackup> {
  const tx = db.transaction(['cards', 'groups']);
  const [cards, groups] = await Promise.all([tx.objectStore('cards').getAll(), tx.objectStore('groups').getAll()]);
  await tx.done;
  return { app: BACKUP_APP, format: BACKUP_FORMAT, exportedAt: now, cards, groups };
}

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
const isText = (v: unknown, allowEmpty = true): v is string => typeof v === 'string' && v.length <= MAX_TEXT && (allowEmpty || v.length > 0);

function parseGroup(raw: unknown): SrsGroup | null {
  if (!isRecord(raw) || !isId(raw.id) || !isFiniteNumber(raw.createdAt) || typeof raw.name !== 'string') return null;
  const name = normalizeGroupName(raw.name);
  if (!name || name.length > MAX_GROUP_NAME_LENGTH) return null;
  return { id: raw.id, name, createdAt: raw.createdAt };
}

function parseCard(raw: unknown): SrsCard | null {
  if (!isRecord(raw)) return null;
  const { id, entryId, headword, reading, glosses, easeFactor, intervalDays, repetitions, dueAt, lastReviewedAt, groupIds = [] } = raw;
  const valid =
    isId(id) &&
    typeof entryId === 'number' &&
    Number.isSafeInteger(entryId) &&
    isText(headword, false) &&
    isText(reading) &&
    isText(glosses) &&
    isFiniteNumber(easeFactor) &&
    easeFactor >= 1 &&
    easeFactor <= 10 &&
    isFiniteNumber(intervalDays) &&
    intervalDays >= 0 &&
    typeof repetitions === 'number' &&
    Number.isInteger(repetitions) &&
    repetitions >= 0 &&
    isFiniteNumber(dueAt) &&
    (lastReviewedAt === null || isFiniteNumber(lastReviewedAt)) &&
    Array.isArray(groupIds) &&
    groupIds.every(isId);
  if (!valid) return null;
  return { id, entryId, headword, reading, glosses, easeFactor, intervalDays, repetitions, dueAt, lastReviewedAt, groupIds: groupIds as number[] };
}

/** Checks a parsed backup file record by record; one bad record rejects the whole file, so a restore is never half-applied. */
export function parseBackup(raw: unknown): { ok: true; backup: SrsBackup } | { ok: false; reason: ImportFailure } {
  if (!isRecord(raw) || raw.app !== BACKUP_APP || raw.format !== BACKUP_FORMAT || !Array.isArray(raw.cards) || !Array.isArray(raw.groups)) {
    return { ok: false, reason: 'not-a-backup' };
  }
  if (raw.cards.length > MAX_BACKUP_CARDS || raw.groups.length > MAX_BACKUP_GROUPS) return { ok: false, reason: 'too-large' };
  const groups = raw.groups.map(parseGroup);
  const cards = raw.cards.map(parseCard);
  if (groups.includes(null) || cards.includes(null)) return { ok: false, reason: 'invalid' };
  return {
    ok: true,
    backup: {
      app: BACKUP_APP,
      format: BACKUP_FORMAT,
      exportedAt: isFiniteNumber(raw.exportedAt) ? raw.exportedAt : 0,
      cards: cards as SrsCard[],
      groups: groups as SrsGroup[],
    },
  };
}

/** Maps each backup group id to a group here: an existing one with the same name (ignoring case), or a newly created one. */
async function mergeGroups(
  addGroup: (group: SrsGroup) => Promise<number>,
  existing: SrsGroup[],
  incoming: SrsGroup[],
): Promise<{ idMap: Map<number, number>; added: number }> {
  const byName = new Map(existing.map((g) => [g.name.toLowerCase(), g.id]));
  const idMap = new Map<number, number>();
  let added = 0;
  for (const group of incoming) {
    const key = group.name.toLowerCase();
    let id = byName.get(key);
    if (id === undefined) {
      id = await addGroup({ name: group.name, createdAt: group.createdAt } as SrsGroup);
      byName.set(key, id);
      added++;
    }
    idMap.set(group.id, id);
  }
  return { idMap, added };
}

/**
 * Merges a backup into the saved data, in one transaction. Words already
 * saved (same dictionary entry) keep their own review progress and just
 * join the backup's groups too; new words come in with the progress they
 * had. Groups are matched by name, so restoring twice duplicates nothing.
 */
export async function importSrsData(db: SrsDB, raw: unknown): Promise<ImportResult> {
  const parsed = parseBackup(raw);
  if (!parsed.ok) return parsed;
  const { cards, groups } = parsed.backup;

  const tx = db.transaction(['cards', 'groups'], 'readwrite');
  const groupStore = tx.objectStore('groups');
  const cardStore = tx.objectStore('cards');
  const { idMap, added: addedGroups } = await mergeGroups((group) => groupStore.add(group), await groupStore.getAll(), groups);
  const savedByEntry = new Map((await cardStore.getAll()).map((card) => [card.entryId, card]));

  let addedWords = 0;
  let updatedWords = 0;
  for (const card of cards) {
    const mappedGroups = (card.groupIds ?? []).map((id) => idMap.get(id)).filter((id): id is number => id !== undefined);
    const saved = savedByEntry.get(card.entryId);
    if (saved) {
      const merged = [...new Set([...(saved.groupIds ?? []), ...mappedGroups])];
      if (merged.length !== (saved.groupIds ?? []).length) {
        const updated = { ...saved, groupIds: merged };
        await cardStore.put(updated);
        savedByEntry.set(card.entryId, updated);
        updatedWords++;
      }
      continue;
    }
    const { id: _oldId, ...rest } = card;
    const fresh: NewSrsCard = { ...rest, groupIds: [...new Set(mappedGroups)] };
    const id = (await cardStore.add(fresh as SrsCard)) as number;
    savedByEntry.set(card.entryId, { ...fresh, id });
    addedWords++;
  }
  await tx.done;
  return { ok: true, addedWords, updatedWords, addedGroups };
}
