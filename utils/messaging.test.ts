import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import {
  requestEntry,
  requestKanji,
  requestExamples,
  registerMessageHandlers,
  requestAddToAnki,
  requestAddToSrs,
  requestAllSrsCards,
  requestDeleteSrsCard,
  requestDictionaryCount,
  requestDueSrsCards,
  requestDueSrsCount,
  requestExportSrsData,
  requestGenerateExamples,
  requestImportSrsData,
  requestLookup,
  requestRandomGlosses,
  requestReviewSrsCard,
  requestSrsGroups,
} from './messaging.ts';
import { createCard } from './srs/scheduler.ts';
import { EXTENSION_ID, EXTENSION_ORIGIN, type FakeRuntime } from './testing/fake-runtime.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeRuntime } = await import('./testing/fake-runtime.ts');
  return { browser: { runtime: createFakeRuntime() } };
});

const runtime = browser.runtime as unknown as FakeRuntime;
const CARD = createCard(1, '読む', 'よむ', 'to read', 0);
const SAVED = { ...CARD, id: 1 };
const BACKUP = { app: 'KanjiFlow' as const, format: 1 as const, exportedAt: 0, cards: [SAVED], groups: [] };

function handlers(fail = false) {
  const run = <T>(value: T) => vi.fn(async () => (fail ? Promise.reject(new Error('boom')) : value));
  return {
    lookup: run({ matchedText: '読む', reasons: [], entries: [] }),
    addToAnki: run({ ok: true as const, noteId: 5 }),
    getDictionaryCount: run(219_000),
    addToSrs: run(SAVED),
    getDueSrsCount: run(3),
    getDueSrsCards: run([SAVED]),
    reviewSrsCard: run(SAVED),
    getAllSrsCards: run([SAVED]),
    deleteSrsCard: run(true),
    getRandomGlosses: run(['blue']),
    getKanji: run([{ literal: '読', on: ['ドク'], kun: ['よ.む'], meanings: ['read'], strokes: 14, grade: 2 }]),
    getExamples: run([{ senseIndex: 0, tatoebaId: 1, form: '読む', japanese: '本を読む。', english: 'I read books.' }]),
    getEntry: run({ id: 1, kanji: ['読む'], readings: ['よむ'], priority: [], senses: [{ pos: ['v5m'], glosses: ['to read'] }] }),
    srsGroups: run([]) as never,
    generateExamples: run({ ok: true as const, sentences: ['本を読む。'] }),
    exportSrsData: run(BACKUP),
    importSrsData: run({ ok: true as const, addedWords: 1, updatedWords: 0, addedGroups: 0 }),
  };
}

beforeEach(() => {
  runtime.listeners.length = 0;
  runtime.sender = { id: EXTENSION_ID, url: `${EXTENSION_ORIGIN}review.html`, tab: { id: 1 } };
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('round trips through the background', () => {
  it('every request helper reaches its handler and returns its answer', async () => {
    const h = handlers();
    registerMessageHandlers(h);

    expect(await requestLookup('読む', 0)).toMatchObject({ matchedText: '読む' });
    expect(await requestAddToAnki({ deckName: 'J', modelName: 'Basic', fields: { Front: 'a' } })).toEqual({ ok: true, noteId: 5 });
    expect(await requestDictionaryCount()).toBe(219_000);
    expect(await requestAddToSrs(CARD, 2)).toEqual(SAVED);
    expect(h.addToSrs).toHaveBeenCalledWith(expect.objectContaining({ headword: '読む' }), 2);
    expect(await requestDueSrsCount()).toBe(3);
    expect(await requestDueSrsCards(20)).toEqual([SAVED]);
    expect(await requestReviewSrsCard(1, 'good')).toEqual(SAVED);
    expect(await requestAllSrsCards()).toEqual([SAVED]);
    expect(await requestDeleteSrsCard(1)).toBe(true);
    expect(await requestRandomGlosses(5)).toEqual(['blue']);
    expect(await requestEntry(1)).toMatchObject({ kanji: ['読む'] });
    expect(await requestExamples(1, 3)).toEqual([expect.objectContaining({ japanese: '本を読む。' })]);
    expect(h.getExamples).toHaveBeenCalledWith(1, 3);
    expect(await requestKanji('読む')).toEqual([expect.objectContaining({ literal: '読' })]);
    expect(await requestSrsGroups({ op: 'list' })).toEqual([]);
    expect(await requestGenerateExamples('読む', 'よむ', 'to read')).toEqual({ ok: true, sentences: ['本を読む。'] });
    expect(await requestExportSrsData()).toEqual(BACKUP);
    expect(await requestImportSrsData(BACKUP)).toMatchObject({ ok: true, addedWords: 1 });
  });

  it('a failing handler still answers, with each message’s safe fallback', async () => {
    registerMessageHandlers(handlers(true));

    expect(await requestLookup('読む', 0)).toBeNull();
    expect(await requestAddToAnki({ deckName: 'J', modelName: 'Basic', fields: {} })).toEqual({ ok: false, reason: 'unreachable' });
    expect(await requestDictionaryCount()).toBe(0);
    await expect(requestAddToSrs(CARD)).rejects.toThrow('boom');
    expect(await requestDueSrsCount()).toBe(0);
    expect(await requestDueSrsCards(20)).toEqual([]);
    expect(await requestReviewSrsCard(1, 'good')).toBeNull();
    expect(await requestAllSrsCards()).toBeNull();
    expect(await requestDeleteSrsCard(1)).toBe(false);
    expect(await requestRandomGlosses(5)).toEqual([]);
    await expect(requestSrsGroups({ op: 'list' })).rejects.toThrow('Could not update your word groups.');
    expect(await requestGenerateExamples('読む', 'よむ', 'to read')).toEqual({ ok: false, reason: 'unreachable' });
    expect(await requestExportSrsData()).toBeNull();
    expect(await requestImportSrsData(BACKUP)).toEqual({ ok: false, reason: 'failed' });
  });

  it('with no background listening yet, helpers fall back instead of hanging', async () => {
    expect(await requestLookup('読む', 0)).toBeNull();
    expect(await requestAllSrsCards()).toBeNull();
    expect(await requestImportSrsData({})).toEqual({ ok: false, reason: 'failed' });
  });
});

describe('the background refuses what it shouldn’t do', () => {
  it('a web page’s content script may look up and add words, but not read back, edit or delete them', async () => {
    const h = handlers();
    registerMessageHandlers(h);
    runtime.sender = { id: EXTENSION_ID, url: 'https://example.com/', tab: { id: 9 } };

    expect(await requestLookup('読む', 0)).toMatchObject({ matchedText: '読む' });
    expect(await requestExamples(1, 2)).toHaveLength(1); // bundled dictionary data - fine for a page
    expect(await requestAddToSrs(CARD)).toEqual(SAVED);
    expect(await requestSrsGroups({ op: 'list' })).toEqual([]);

    expect(await requestAllSrsCards()).toBeNull();
    expect(await requestEntry(1)).toBeNull();
    expect(await requestDeleteSrsCard(1)).toBe(false);
    await expect(requestSrsGroups({ op: 'delete', groupId: 1 })).rejects.toThrow();
    expect(await requestExportSrsData()).toBeNull();
    expect(h.getAllSrsCards).not.toHaveBeenCalled();
    expect(h.deleteSrsCard).not.toHaveBeenCalled();
    expect(h.exportSrsData).not.toHaveBeenCalled();
  });

  it('ignores another extension and malformed messages, without calling any handler', async () => {
    const h = handlers();
    registerMessageHandlers(h);
    runtime.sender = { id: 'other-extension', url: 'chrome-extension://other-extension/x.html' };
    expect(await requestAllSrsCards()).toBeNull();

    runtime.sender = { id: EXTENSION_ID, url: `${EXTENSION_ORIGIN}review.html` };
    expect(await runtime.sendMessage({ type: 'deleteSrsCard', cardId: 'all' })).toBeUndefined();
    expect(await runtime.sendMessage({ type: 'getRandomGlosses', count: 1e9 })).toEqual({ glosses: ['blue'] });
    expect(h.getRandomGlosses).toHaveBeenCalledWith(50);
    expect(h.getAllSrsCards).not.toHaveBeenCalled();
    expect(h.deleteSrsCard).not.toHaveBeenCalled();
  });
});
