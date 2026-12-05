import { describe, expect, it } from 'vitest';
import { isAllowedSender, parseMessage } from './message-guard.ts';

const EXTENSION_ID = 'abcdefghijklmnop';
const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}/`;
const fromPage = { id: EXTENSION_ID, url: 'https://example.com/article', tab: { id: 1 } };
const fromReviewPage = { id: EXTENSION_ID, url: `${EXTENSION_ORIGIN}review.html#words`, tab: { id: 2 } };

const NEW_CARD = {
  entryId: 7,
  headword: '読む',
  reading: 'よむ',
  glosses: 'to read',
  easeFactor: 2.5,
  intervalDays: 0,
  repetitions: 0,
  dueAt: 1,
  lastReviewedAt: null,
};

describe('parseMessage', () => {
  it('rejects anything that is not a known message object', () => {
    expect(parseMessage(null)).toBeNull();
    expect(parseMessage('lookup')).toBeNull();
    expect(parseMessage({ type: 'dropDatabase' })).toBeNull();
    expect(parseMessage({})).toBeNull();
  });

  it('accepts a lookup and rejects an out-of-range cursor or an oversized text', () => {
    expect(parseMessage({ type: 'lookup', text: '読みました', cursorIndex: 0 })).toEqual({ type: 'lookup', text: '読みました', cursorIndex: 0 });
    expect(parseMessage({ type: 'lookup', text: '読む', cursorIndex: 5 })).toBeNull();
    expect(parseMessage({ type: 'lookup', text: '読む', cursorIndex: -1 })).toBeNull();
    expect(parseMessage({ type: 'lookup', text: 'あ'.repeat(10_000), cursorIndex: 0 })).toBeNull();
    expect(parseMessage({ type: 'lookup', text: 42, cursorIndex: 0 })).toBeNull();
  });

  it('clamps counts and limits instead of trusting them', () => {
    expect(parseMessage({ type: 'getRandomGlosses', count: 1_000_000 })).toEqual({ type: 'getRandomGlosses', count: 50 });
    expect(parseMessage({ type: 'getRandomGlosses', count: -3 })).toEqual({ type: 'getRandomGlosses', count: 0 });
    expect(parseMessage({ type: 'getRandomGlosses', count: 'many' })).toBeNull();
    expect(parseMessage({ type: 'getDueSrsCards', limit: 1e9 })).toEqual({ type: 'getDueSrsCards', limit: 500 });
  });

  it('only accepts positive integer ids and known review answers', () => {
    expect(parseMessage({ type: 'deleteSrsCard', cardId: 3 })).toEqual({ type: 'deleteSrsCard', cardId: 3 });
    expect(parseMessage({ type: 'getEntry', entryId: 1358280 })).toEqual({ type: 'getEntry', entryId: 1358280 });
    expect(parseMessage({ type: 'getEntry', entryId: '1' })).toBeNull();
    expect(parseMessage({ type: 'getExamples', entryId: 5, limit: 1e6 })).toEqual({ type: 'getExamples', entryId: 5, limit: 10 });
    expect(parseMessage({ type: 'getExamples', entryId: 0, limit: 3 })).toBeNull();
    expect(parseMessage({ type: 'getExamples', entryId: 5 })).toBeNull();
    expect(parseMessage({ type: 'getKanji', text: '読む' })).toEqual({ type: 'getKanji', text: '読む' });
    expect(parseMessage({ type: 'getKanji', text: '' })).toBeNull();
    expect(parseMessage({ type: 'getKanji', text: 'x'.repeat(5000) })).toBeNull();
    expect(parseMessage({ type: 'deleteSrsCard', cardId: 1.5 })).toBeNull();
    expect(parseMessage({ type: 'deleteSrsCard', cardId: '3' })).toBeNull();
    expect(parseMessage({ type: 'reviewSrsCard', cardId: 3, quality: 'good' })).toEqual({ type: 'reviewSrsCard', cardId: 3, quality: 'good' });
    expect(parseMessage({ type: 'reviewSrsCard', cardId: 3, quality: 'perfect' })).toBeNull();
  });

  it('rebuilds a new SRS card from its word fields, ignoring any scheduling the sender made up', () => {
    const parsed = parseMessage({
      type: 'addToSrs',
      card: { ...NEW_CARD, intervalDays: 9999, repetitions: 50, groupIds: [1, 2, 3] },
      groupId: 2,
    });
    expect(parsed).toMatchObject({ type: 'addToSrs', groupId: 2, card: { entryId: 7, headword: '読む', reading: 'よむ', glosses: 'to read', intervalDays: 0, repetitions: 0 } });
    expect(parsed && 'card' in parsed && 'groupIds' in parsed.card).toBe(false);
    expect(parseMessage({ type: 'addToSrs', card: { ...NEW_CARD, headword: '' } })).toBeNull();
    expect(parseMessage({ type: 'addToSrs', card: NEW_CARD, groupId: 0 })).toBeNull();
    expect(parseMessage({ type: 'addToSrs', card: NEW_CARD })).toMatchObject({ groupId: null });
  });

  it('validates Anki cards: string fields only, bounded sizes', () => {
    const card = { deckName: 'Japanese', modelName: 'Basic', fields: { Front: '読む', Back: 'to read' } };
    expect(parseMessage({ type: 'addToAnki', card })).toEqual({ type: 'addToAnki', card: { ...card, tags: [] } });
    expect(parseMessage({ type: 'addToAnki', card: { ...card, fields: { Front: 1 } } })).toBeNull();
    expect(parseMessage({ type: 'addToAnki', card: { ...card, deckName: 'x'.repeat(1000) } })).toBeNull();
    expect(parseMessage({ type: 'addToAnki', card: { ...card, tags: ['ok', 3] } })).toBeNull();
  });

  it('validates every word-group operation', () => {
    expect(parseMessage({ type: 'srsGroups', op: 'list' })).toEqual({ type: 'srsGroups', op: 'list' });
    expect(parseMessage({ type: 'srsGroups', op: 'create', name: 'Verbs' })).toEqual({ type: 'srsGroups', op: 'create', name: 'Verbs' });
    expect(parseMessage({ type: 'srsGroups', op: 'create', name: 'x'.repeat(5000) })).toBeNull();
    expect(parseMessage({ type: 'srsGroups', op: 'delete', groupId: 2 })).toEqual({ type: 'srsGroups', op: 'delete', groupId: 2 });
    expect(parseMessage({ type: 'srsGroups', op: 'cards', groupId: -2 })).toBeNull();
    expect(parseMessage({ type: 'srsGroups', op: 'addCard', cardId: 1, groupId: 2 })).toEqual({ type: 'srsGroups', op: 'addCard', cardId: 1, groupId: 2 });
    expect(parseMessage({ type: 'srsGroups', op: 'removeCard', cardId: 1 })).toBeNull();
    expect(parseMessage({ type: 'srsGroups', op: 'wipe' })).toBeNull();
  });

  it('accepts simple no-argument messages and bounded example requests', () => {
    for (const type of ['getDictionaryCount', 'getDueSrsCount', 'getAllSrsCards', 'exportSrsData']) expect(parseMessage({ type })).toEqual({ type });
    expect(parseMessage({ type: 'generateExamples', headword: '読む', reading: 'よむ', gloss: 'to read' })).toEqual({
      type: 'generateExamples',
      headword: '読む',
      reading: 'よむ',
      gloss: 'to read',
    });
    expect(parseMessage({ type: 'generateExamples', headword: '読む', reading: 'よむ', gloss: 'x'.repeat(5000) })).toBeNull();
  });

  it('passes an import payload through for the importer to validate in full', () => {
    expect(parseMessage({ type: 'importSrsData', data: { version: 1 } })).toEqual({ type: 'importSrsData', data: { version: 1 } });
  });
});

describe('isAllowedSender', () => {
  it('refuses messages from another extension', () => {
    expect(isAllowedSender({ type: 'lookup', text: 'a', cursorIndex: 0 }, { ...fromPage, id: 'someone-else' }, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(false);
  });

  it('lets content scripts look words up, add them, list groups and ask for examples', () => {
    expect(isAllowedSender({ type: 'lookup', text: 'a', cursorIndex: 0 }, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    expect(isAllowedSender({ type: 'addToSrs', card: NEW_CARD, groupId: null }, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    expect(isAllowedSender({ type: 'srsGroups', op: 'list' }, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    expect(isAllowedSender({ type: 'generateExamples', headword: 'a', reading: 'a', gloss: 'a' }, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    expect(isAllowedSender({ type: 'getExamples', entryId: 1, limit: 3 }, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
  });

  it('keeps reading, changing and deleting saved words to the extension’s own pages', () => {
    for (const message of [
      { type: 'deleteSrsCard', cardId: 1 },
      { type: 'getAllSrsCards' },
      { type: 'getEntry', entryId: 1 },
      { type: 'reviewSrsCard', cardId: 1, quality: 'good' },
      { type: 'srsGroups', op: 'delete', groupId: 1 },
      { type: 'srsGroups', op: 'create', name: 'x' },
      { type: 'exportSrsData' },
      { type: 'importSrsData', data: {} },
    ] as const) {
      expect(isAllowedSender(message, fromPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(false);
      expect(isAllowedSender(message, fromReviewPage, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    }
  });

  it('treats a sender with no URL (e.g. the toolbar popup on some browsers) as an extension page only when it has no tab', () => {
    expect(isAllowedSender({ type: 'getAllSrsCards' }, { id: EXTENSION_ID }, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(true);
    expect(isAllowedSender({ type: 'getAllSrsCards' }, { id: EXTENSION_ID, tab: { id: 3 } }, EXTENSION_ID, EXTENSION_ORIGIN)).toBe(false);
  });
});
