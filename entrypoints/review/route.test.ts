import { describe, expect, it } from 'vitest';
import { parseRoute, tabFor } from './route.ts';

describe('parseRoute', () => {
  it('maps each hash to its view', () => {
    expect(parseRoute('')).toEqual({ name: 'due' });
    expect(parseRoute('#')).toEqual({ name: 'due' });
    expect(parseRoute('#words')).toEqual({ name: 'words' });
    expect(parseRoute('#groups')).toEqual({ name: 'groups' });
    expect(parseRoute('#courses')).toEqual({ name: 'courses' });
    expect(parseRoute('#pro')).toEqual({ name: 'pro' });
    expect(parseRoute('#group/3')).toEqual({ name: 'group', groupId: 3 });
    expect(parseRoute('#word/12')).toEqual({ name: 'word', cardId: 12 });
    expect(parseRoute('#practice')).toEqual({ name: 'practice', groupId: null });
    expect(parseRoute('#practice/7')).toEqual({ name: 'practice', groupId: 7 });
  });

  it('falls back to the review for anything malformed', () => {
    for (const hash of ['#group', '#group/0', '#group/-1', '#group/1.5', '#group/abc', '#practice/x', '#words/2', '#pro/1', '#word', '#word/x', '#nope']) {
      expect(parseRoute(hash)).toEqual({ name: 'due' });
    }
  });
});

describe('tabFor', () => {
  it('highlights Groups for a single group, and the route itself otherwise', () => {
    expect(tabFor({ name: 'group', groupId: 1 })).toBe('groups');
    expect(tabFor({ name: 'practice', groupId: 1 })).toBe('practice');
    expect(tabFor({ name: 'word', cardId: 1 })).toBe('words');
    expect(tabFor({ name: 'due' })).toBe('due');
  });
});
