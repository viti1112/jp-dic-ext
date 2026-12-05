import { appendAnkiLog } from '@/utils/anki-log.ts';
import { addNoteToAnki, unescapeAnkiHtml } from '@/utils/anki.ts';
import { getClaudeApiKey } from '@/utils/claude-settings.ts';
import { generateExampleSentences } from '@/utils/claude.ts';
import { openDictionaryDB, randomEntries, seedIfEmpty } from '@/utils/dictionary/db.ts';
import { entryDisplayFields } from '@/utils/dictionary/display.ts';
import { lookupAtCursor } from '@/utils/dictionary/lookup.ts';
import { examplesFor, loadExamples, type ExamplesIndex } from '@/utils/examples/store.ts';
import { kanjiForEntries, kanjiForText, loadKanjiDictionary, type KanjiDictionary } from '@/utils/kanji/store.ts';
import { registerMessageHandlers } from '@/utils/messaging.ts';
import { exportSrsData, importSrsData } from '@/utils/srs/backup.ts';
import { runGroupOperation } from '@/utils/srs/group-operations.ts';
import { addCardIfNew, countDueCards, deleteCard, getAllCards, getDueCards, openSrsDB, reviewCardById } from '@/utils/srs/db.ts';

export default defineBackground(() => {
  // MV3 service workers must register their event listeners synchronously,
  // during the script's initial (synchronous) evaluation - a listener added
  // only after an `await` can lose a message that arrives while the worker
  // is still cold-starting ("Could not establish connection. Receiving end
  // does not exist."), since Chrome doesn't guarantee it's registered in
  // time to catch whatever woke the worker up in the first place. So this
  // function itself stays synchronous: both databases start opening here,
  // unawaited, and registerMessageHandlers() runs synchronously right after
  // - every handler below awaits its own readiness promise internally
  // instead of the registration itself waiting on it. A handler that awaits
  // a rejected readiness promise simply throws, which registerMessageHandlers'
  // own per-message-type catch already maps to that message's safe fallback
  // (count: 0, match: null, cards: [], ...) - so there's no need for each
  // handler to also null-check and fall back by hand.
  const dictionaryReady = (async () => {
    const dictionaryDb = await openDictionaryDB();
    const count = await seedIfEmpty(
      dictionaryDb,
      browser.runtime.getURL('/dictionary/jmdict-en.json'),
      browser.runtime.getURL('/dictionary/version.json'),
    );
    console.log(`Dictionary ready: ${count} entries.`);
    return dictionaryDb;
  })();
  const srsReady = openSrsDB();

  // Attaching a rejection handler here (even one that doesn't store the
  // resulting promise) is enough to stop an eventual rejection from
  // surfacing as an unhandled-promise-rejection warning before any message
  // that `await`s the same promise ever arrives - and it logs a diagnostic
  // each failure otherwise wouldn't get.
  dictionaryReady.catch((error: unknown) => console.error('Dictionary failed to load - lookups will be unavailable:', error));
  srsReady.catch((error: unknown) => console.error('SRS database failed to open - mini-SRS features will be unavailable:', error));

  // Kanji readings load on the first lookup, not at startup: most service
  // worker wake-ups (SRS counts, reviews) never need them. A failed load is
  // forgotten so the next lookup tries again; until then the popup simply
  // shows no kanji block.
  let kanjiReady: Promise<KanjiDictionary> | null = null;
  function kanjiDictionary(): Promise<KanjiDictionary> {
    kanjiReady ??= loadKanjiDictionary(browser.runtime.getURL('/dictionary/kanjidic.json')).catch((error: unknown) => {
      console.error('Kanji readings failed to load - the popup will show words without them:', error);
      kanjiReady = null;
      return new Map();
    });
    return kanjiReady;
  }

  // Same lazy, retry-after-failure loading for the Tatoeba example sentences
  // (~5 MB): only a word page or the popup's Example button needs them.
  let examplesReady: Promise<ExamplesIndex> | null = null;
  function exampleSentences(): Promise<ExamplesIndex> {
    examplesReady ??= loadExamples(browser.runtime.getURL('/dictionary/examples.json')).catch((error: unknown) => {
      console.error('Example sentences failed to load:', error);
      examplesReady = null;
      return new Map();
    });
    return examplesReady;
  }

  registerMessageHandlers({
    lookup: async (text, cursorIndex) => {
      const [match, kanji] = await Promise.all([lookupAtCursor(await dictionaryReady, text, cursorIndex), kanjiDictionary()]);
      return match && { ...match, kanji: kanjiForEntries(match.entries, kanji) };
    },
    getDictionaryCount: async () => (await dictionaryReady).count('entries'),
    addToAnki: async (card) => {
      const result = await addNoteToAnki(card);
      if (result.ok) {
        // A logging failure must never mask a successful Anki add - the
        // note already exists in Anki either way, and the caller (the
        // popup's "+Anki" button) treats any rejection here as a reason to
        // let the user retry, which would create a duplicate note.
        try {
          await appendAnkiLog(unescapeAnkiHtml(card.fields.Front ?? ''));
        } catch (error) {
          console.error('Failed to append to the Anki log (note was still added successfully):', error);
        }
      }
      return result;
    },
    addToSrs: async (card, groupId) => addCardIfNew(await srsReady, card, groupId),
    getDueSrsCount: async () => countDueCards(await srsReady),
    getDueSrsCards: async (limit) => getDueCards(await srsReady, limit),
    reviewSrsCard: async (cardId, quality) => reviewCardById(await srsReady, cardId, quality),
    getAllSrsCards: async () => getAllCards(await srsReady),
    deleteSrsCard: async (cardId) => deleteCard(await srsReady, cardId),
    srsGroups: async (operation) => runGroupOperation(await srsReady, operation),
    getRandomGlosses: async (count) =>
      (await randomEntries(await dictionaryReady, count)).map((entry) => entryDisplayFields(entry).glosses.join('; ')),
    getKanji: async (text) => kanjiForText(text, await kanjiDictionary()),
    getExamples: async (entryId, limit) => examplesFor(await exampleSentences(), entryId, limit),
    getEntry: async (entryId) => (await (await dictionaryReady).get('entries', entryId)) ?? null,
    exportSrsData: async () => exportSrsData(await srsReady),
    importSrsData: async (data) => importSrsData(await srsReady, data),
    generateExamples: async (headword, reading, gloss) => {
      const apiKey = await getClaudeApiKey();
      return generateExampleSentences(apiKey, headword, reading, gloss);
    },
  });
});
