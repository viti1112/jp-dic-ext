/** A place on the review page, from its URL hash. */
export type Route =
  | { name: 'due' }
  | { name: 'words' }
  | { name: 'groups' }
  | { name: 'courses' }
  | { name: 'pro' }
  | { name: 'group'; groupId: number }
  | { name: 'word'; cardId: number }
  | { name: 'practice'; groupId: number | null };

/** Parses the hash: '', #words, #groups, #courses, #pro, #group/ID, #word/ID, #practice or #practice/ID. Anything else is the review. */
export function parseRoute(hash: string): Route {
  const [name, id] = hash.replace(/^#/, '').split('/');
  const groupId = Number(id);
  const hasGroupId = Number.isSafeInteger(groupId) && groupId > 0;
  if ((name === 'words' || name === 'groups' || name === 'courses' || name === 'pro') && id === undefined) return { name };
  if (name === 'group' && hasGroupId) return { name, groupId };
  if (name === 'word' && hasGroupId) return { name, cardId: groupId };
  if (name === 'practice' && (id === undefined || hasGroupId)) return { name, groupId: hasGroupId ? groupId : null };
  return { name: 'due' };
}

/** The tab to highlight: a single group lives under Groups, a single word under My words. */
export function tabFor(route: Route): string {
  if (route.name === 'group') return 'groups';
  return route.name === 'word' ? 'words' : route.name;
}
