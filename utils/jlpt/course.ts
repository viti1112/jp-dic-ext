import { entryDisplayFields } from '../dictionary/display.ts';
import type { DictionaryEntry } from '../dictionary/types.ts';
import type { CreateGroupResult, GroupWithCount } from '../srs/groups.ts';
import { createCard } from '../srs/scheduler.ts';
import type { NewSrsCard, SrsCard } from '../srs/types.ts';
import { JLPT_LEVEL_INFO, JLPT_LEVELS, type JlptFile, type JlptLevel } from './levels.ts';

/** How many new words one "Add words" click can take: Free users get the first, Pro users choose. */
export const BATCH_SIZES = [10, 20, 50] as const;
export const FREE_BATCH_SIZE = BATCH_SIZES[0];

/** What the course logic needs from the rest of the extension - the review page passes the real messages, tests pass fakes. */
export interface CourseDeps {
  listGroups(): Promise<GroupWithCount[]>;
  createGroup(name: string): Promise<CreateGroupResult>;
  allCards(): Promise<SrsCard[] | null>;
  getEntry(entryId: number): Promise<DictionaryEntry | null>;
  addCard(card: NewSrsCard, groupId: number): Promise<SrsCard>;
}

export interface CourseProgress {
  level: JlptLevel;
  /** Words in the level's list. */
  total: number;
  /** Of those, how many are in the course's group already. */
  added: number;
  /** Of the added ones, how many have been reviewed successfully at least once. */
  learned: number;
  /** The course's group, once the course has been started. */
  groupId: number | null;
}

function findCourseGroup(groups: GroupWithCount[], level: JlptLevel): GroupWithCount | undefined {
  const name = JLPT_LEVEL_INFO[level].name.toLowerCase();
  return groups.find((group) => group.name.toLowerCase() === name);
}

/** Every level's progress, from the user's groups and saved words. */
export function courseProgress(file: JlptFile, groups: GroupWithCount[], cards: SrsCard[]): CourseProgress[] {
  return JLPT_LEVELS.map((level) => {
    const ids = new Set(file.levels[level]);
    const groupId = findCourseGroup(groups, level)?.id ?? null;
    const inCourse = groupId === null ? [] : cards.filter((card) => ids.has(card.entryId) && card.groupIds?.includes(groupId));
    return {
      level,
      total: ids.size,
      added: inCourse.length,
      learned: inCourse.filter((card) => card.repetitions > 0).length,
      groupId,
    };
  });
}

export type AddWordsResult =
  | { ok: true; groupId: number; added: number; remaining: number }
  | { ok: false; reason: 'pro' | 'group' | 'cards' };

/** The course's group, created on first use. */
async function ensureCourseGroup(deps: CourseDeps, level: JlptLevel): Promise<number | null> {
  const existing = findCourseGroup(await deps.listGroups(), level);
  if (existing) return existing.id;
  const created = await deps.createGroup(JLPT_LEVEL_INFO[level].name);
  if (created.ok) return created.group.id;
  // Another tab may have just created it.
  return findCourseGroup(await deps.listGroups(), level)?.id ?? null;
}

/**
 * Adds the next `count` words of a level, in list order, to the user's
 * words and to the level's group. A word that's already saved just joins
 * the group (no duplicate card); one missing from the dictionary is skipped.
 */
export async function addNextWords(
  deps: CourseDeps,
  file: JlptFile,
  level: JlptLevel,
  count: number,
  pro: boolean,
  now = Date.now(),
): Promise<AddWordsResult> {
  if (JLPT_LEVEL_INFO[level].pro && !pro) return { ok: false, reason: 'pro' };
  const batch = pro ? count : Math.min(count, FREE_BATCH_SIZE);
  const groupId = await ensureCourseGroup(deps, level);
  if (groupId === null) return { ok: false, reason: 'group' };
  const cards = await deps.allCards();
  if (cards === null) return { ok: false, reason: 'cards' };

  const inGroup = new Set(cards.filter((card) => card.groupIds?.includes(groupId)).map((card) => card.entryId));
  const pending = file.levels[level].filter((id) => !inGroup.has(id));
  let added = 0;
  let checked = 0;
  for (const entryId of pending) {
    if (added >= batch) break;
    checked++;
    const entry = await deps.getEntry(entryId);
    if (!entry) continue;
    const { headword, reading, glosses } = entryDisplayFields(entry);
    await deps.addCard(createCard(entry.id, headword, reading, glosses.join('; '), now), groupId);
    added++;
  }
  return { ok: true, groupId, added, remaining: pending.length - checked };
}
