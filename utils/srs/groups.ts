import { withGroup, type SrsDB } from './db.ts';
import type { SrsCard, SrsGroup } from './types.ts';

/** Longest group name accepted - long enough for any sensible name, short enough for a tab or a dropdown. */
export const MAX_GROUP_NAME_LENGTH = 40;

export interface GroupWithCount extends SrsGroup {
  wordCount: number;
}

export type CreateGroupResult = { ok: true; group: SrsGroup } | { ok: false; reason: 'empty' | 'too-long' | 'duplicate' };

/** Trims and collapses inner whitespace - "  JLPT   N5 " and "JLPT N5" are the same name. */
export function normalizeGroupName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Creates a group with a user-chosen name; names must be non-empty, at most MAX_GROUP_NAME_LENGTH, and unique (ignoring case). */
export async function createGroup(db: SrsDB, rawName: string, now = Date.now()): Promise<CreateGroupResult> {
  const name = normalizeGroupName(rawName);
  if (!name) return { ok: false, reason: 'empty' };
  if (name.length > MAX_GROUP_NAME_LENGTH) return { ok: false, reason: 'too-long' };
  const tx = db.transaction('groups', 'readwrite');
  const existing = await tx.store.getAll();
  if (existing.some((group) => group.name.toLowerCase() === name.toLowerCase())) {
    await tx.done;
    return { ok: false, reason: 'duplicate' };
  }
  const id = await tx.store.add({ name, createdAt: now } as SrsGroup);
  await tx.done;
  return { ok: true, group: { id, name, createdAt: now } };
}

/** Every group, oldest first, each with how many words it has. */
export async function getGroups(db: SrsDB): Promise<GroupWithCount[]> {
  const tx = db.transaction(['groups', 'cards']);
  const groups = await tx.objectStore('groups').getAll();
  const index = tx.objectStore('cards').index('groupIds');
  const counts = await Promise.all(groups.map((group) => index.count(group.id)));
  await tx.done;
  return groups.map((group, i) => ({ ...group, wordCount: counts[i] ?? 0 })).sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
}

/** The words in a group, newest first; `null` if there is no such group. */
export async function getGroupCards(db: SrsDB, groupId: number): Promise<SrsCard[] | null> {
  const tx = db.transaction(['groups', 'cards']);
  const group = await tx.objectStore('groups').get(groupId);
  const cards = group ? await tx.objectStore('cards').index('groupIds').getAll(groupId) : null;
  await tx.done;
  return cards ? cards.sort((a, b) => b.id - a.id) : null;
}

/** Puts a saved word into a group; false if either doesn't exist. */
export async function addCardToGroup(db: SrsDB, cardId: number, groupId: number): Promise<boolean> {
  const tx = db.transaction(['groups', 'cards'], 'readwrite');
  const [group, card] = await Promise.all([tx.objectStore('groups').get(groupId), tx.objectStore('cards').get(cardId)]);
  if (group && card) {
    const updated = withGroup(card, groupId);
    if (updated !== card) await tx.objectStore('cards').put(updated);
  }
  await tx.done;
  return Boolean(group && card);
}

/** Takes a word out of a group; the word itself stays in "My words". False if it wasn't in the group. */
export async function removeCardFromGroup(db: SrsDB, cardId: number, groupId: number): Promise<boolean> {
  const tx = db.transaction('cards', 'readwrite');
  const card = await tx.store.get(cardId);
  const inGroup = Boolean(card?.groupIds?.includes(groupId));
  if (card && inGroup) await tx.store.put({ ...card, groupIds: card.groupIds!.filter((id) => id !== groupId) });
  await tx.done;
  return inGroup;
}

/** Deletes a group. Its words are not deleted - they just leave the group. False if there was no such group. */
export async function deleteGroup(db: SrsDB, groupId: number): Promise<boolean> {
  const tx = db.transaction(['groups', 'cards'], 'readwrite');
  const groups = tx.objectStore('groups');
  const cards = tx.objectStore('cards');
  const exists = (await groups.getKey(groupId)) !== undefined;
  if (exists) {
    const members = await cards.index('groupIds').getAll(groupId);
    await Promise.all([
      groups.delete(groupId),
      ...members.map((card) => cards.put({ ...card, groupIds: (card.groupIds ?? []).filter((id) => id !== groupId) })),
    ]);
  }
  await tx.done;
  return exists;
}
