import { browser } from 'wxt/browser';
import type { AddToAnkiResult, AnkiCard } from './anki.ts';
import type { GenerateExamplesResult } from './claude.ts';
import type { LookupMatch } from './dictionary/lookup.ts';
import type { DictionaryEntry } from './dictionary/types.ts';
import type { ExampleSentence } from './examples/types.ts';
import type { KanjiInfo } from './kanji/types.ts';
import { isAllowedSender, parseMessage } from './message-guard.ts';
import type { ImportResult, SrsBackup } from './srs/backup.ts';
import type { CreateGroupResult, GroupWithCount } from './srs/groups.ts';
import type { NewSrsCard, ReviewQuality, SrsCard } from './srs/types.ts';

export interface LookupRequestMessage {
  type: 'lookup';
  text: string;
  cursorIndex: number;
}

export interface AddToAnkiRequestMessage {
  type: 'addToAnki';
  card: AnkiCard;
}

export interface GetDictionaryCountRequestMessage {
  type: 'getDictionaryCount';
}

export interface AddToSrsRequestMessage {
  type: 'addToSrs';
  card: NewSrsCard;
  /** Also put the word in this group (whether it's new or already saved). */
  groupId?: number | null;
}

export interface GetDueSrsCountRequestMessage {
  type: 'getDueSrsCount';
}

export interface GetDueSrsCardsRequestMessage {
  type: 'getDueSrsCards';
  limit: number;
}

export interface ReviewSrsCardRequestMessage {
  type: 'reviewSrsCard';
  cardId: number;
  quality: ReviewQuality;
}

export interface GetAllSrsCardsRequestMessage {
  type: 'getAllSrsCards';
}

export interface DeleteSrsCardRequestMessage {
  type: 'deleteSrsCard';
  cardId: number;
}

export interface GetKanjiRequestMessage {
  type: 'getKanji';
  text: string;
}

export interface GetExamplesRequestMessage {
  type: 'getExamples';
  entryId: number;
  limit: number;
}

export interface GetEntryRequestMessage {
  type: 'getEntry';
  entryId: number;
}

export interface GetRandomGlossesRequestMessage {
  type: 'getRandomGlosses';
  count: number;
}

/** Every word-group operation, as one message type with an `op`. */
export type SrsGroupOperation =
  | { op: 'list' }
  | { op: 'create'; name: string }
  | { op: 'delete'; groupId: number }
  | { op: 'cards'; groupId: number }
  | { op: 'addCard'; cardId: number; groupId: number }
  | { op: 'removeCard'; cardId: number; groupId: number };

export type SrsGroupRequestMessage = { type: 'srsGroups' } & SrsGroupOperation;

/** What each operation resolves to. */
export interface SrsGroupResults {
  list: GroupWithCount[];
  create: CreateGroupResult;
  delete: boolean;
  cards: SrsCard[] | null;
  addCard: boolean;
  removeCard: boolean;
}

export interface SrsGroupResponseMessage {
  ok: boolean;
  result?: unknown;
}

export interface GenerateExamplesRequestMessage {
  type: 'generateExamples';
  headword: string;
  reading: string;
  gloss: string;
}

export interface ExportSrsDataRequestMessage {
  type: 'exportSrsData';
}

export interface ImportSrsDataRequestMessage {
  type: 'importSrsData';
  /** A parsed backup file - unknown until utils/srs/backup.ts has checked it. */
  data: unknown;
}

export interface ExportSrsDataResponseMessage {
  /** `null` if the export failed. */
  backup: SrsBackup | null;
}

export interface ImportSrsDataResponseMessage {
  result: ImportResult;
}

export type ExtensionMessage =
  | LookupRequestMessage
  | AddToAnkiRequestMessage
  | GetDictionaryCountRequestMessage
  | AddToSrsRequestMessage
  | GetDueSrsCountRequestMessage
  | GetDueSrsCardsRequestMessage
  | ReviewSrsCardRequestMessage
  | GetAllSrsCardsRequestMessage
  | DeleteSrsCardRequestMessage
  | GetRandomGlossesRequestMessage
  | GetEntryRequestMessage
  | GetExamplesRequestMessage
  | GetKanjiRequestMessage
  | SrsGroupRequestMessage
  | GenerateExamplesRequestMessage
  | ExportSrsDataRequestMessage
  | ImportSrsDataRequestMessage;

export interface LookupResponseMessage {
  match: LookupMatch | null;
}

export interface AddToAnkiResponseMessage {
  result: AddToAnkiResult;
}

export interface GetDictionaryCountResponseMessage {
  count: number;
}

export interface AddToSrsResponseMessage {
  /** `null` if the handler threw - still an explicit response, so the sender's promise resolves instead of hanging. */
  card: SrsCard | null;
  /** Set alongside a `null` card so the caller can surface the real failure reason instead of a generic message. */
  error?: string;
}

export interface GetDueSrsCountResponseMessage {
  count: number;
}

export interface GetDueSrsCardsResponseMessage {
  cards: SrsCard[];
}

export interface ReviewSrsCardResponseMessage {
  card: SrsCard | null;
}

export interface GetAllSrsCardsResponseMessage {
  /** `null` if the handler failed - so the word list can say so instead of looking empty. */
  cards: SrsCard[] | null;
}

export interface DeleteSrsCardResponseMessage {
  deleted: boolean;
}

export interface GetRandomGlossesResponseMessage {
  glosses: string[];
}

export interface GetKanjiResponseMessage {
  kanji: KanjiInfo[];
}

export interface GetExamplesResponseMessage {
  examples: ExampleSentence[];
}

export interface GetEntryResponseMessage {
  entry: DictionaryEntry | null;
}

export interface GenerateExamplesResponseMessage {
  result: GenerateExamplesResult;
}

/** One handler per `ExtensionMessage` variant's `type`, so adding a message type is additive here rather than a rewrite. */
interface MessageHandlers {
  lookup: (text: string, cursorIndex: number) => Promise<LookupMatch | null>;
  addToAnki: (card: AnkiCard) => Promise<AddToAnkiResult>;
  getDictionaryCount: () => Promise<number>;
  addToSrs: (card: NewSrsCard, groupId: number | null) => Promise<SrsCard>;
  getDueSrsCount: () => Promise<number>;
  getDueSrsCards: (limit: number) => Promise<SrsCard[]>;
  reviewSrsCard: (cardId: number, quality: ReviewQuality) => Promise<SrsCard | null>;
  getAllSrsCards: () => Promise<SrsCard[]>;
  deleteSrsCard: (cardId: number) => Promise<boolean>;
  getRandomGlosses: (count: number) => Promise<string[]>;
  getEntry: (entryId: number) => Promise<DictionaryEntry | null>;
  getExamples: (entryId: number, limit: number) => Promise<ExampleSentence[]>;
  getKanji: (text: string) => Promise<KanjiInfo[]>;
  srsGroups: <O extends SrsGroupOperation>(operation: O) => Promise<SrsGroupResults[O['op']]>;
  generateExamples: (headword: string, reading: string, gloss: string) => Promise<GenerateExamplesResult>;
  exportSrsData: () => Promise<SrsBackup>;
  importSrsData: (data: unknown) => Promise<ImportResult>;
}

/**
 * Sent by the content script; resolved by the background's registered
 * handler. Returns `null` (rather than throwing) if the background isn't
 * ready to respond yet — e.g. the extension just started and is still
 * seeding the dictionary - or if the handler itself rejected.
 */
export async function requestLookup(text: string, cursorIndex: number): Promise<LookupMatch | null> {
  const message: LookupRequestMessage = { type: 'lookup', text, cursorIndex };
  const response = (await browser.runtime.sendMessage(message)) as LookupResponseMessage | undefined;
  return response?.match ?? null;
}

/** Same not-ready-yet fallback as `requestLookup`, but AnkiConnect unreachable is itself a distinct, expected outcome - not the fallback path. */
export async function requestAddToAnki(card: AnkiCard): Promise<AddToAnkiResult> {
  const message: AddToAnkiRequestMessage = { type: 'addToAnki', card };
  const response = (await browser.runtime.sendMessage(message)) as AddToAnkiResponseMessage | undefined;
  return response?.result ?? { ok: false, reason: 'unreachable' };
}

/**
 * Sent by the toolbar popup instead of opening its own IndexedDB connection
 * - the background already has the (seeded) database open, so asking it
 * avoids both a second connection and the race of reading the count from a
 * fresh connection before the background's own `seedIfEmpty()` has finished.
 */
export async function requestDictionaryCount(): Promise<number | null> {
  const message: GetDictionaryCountRequestMessage = { type: 'getDictionaryCount' };
  const response = (await browser.runtime.sendMessage(message)) as GetDictionaryCountResponseMessage | undefined;
  return response?.count ?? null;
}

/** Throws if the background doesn't answer or the handler failed - unlike Anki, there's no "expected unreachable" outcome for the local mini-SRS database. */
export async function requestAddToSrs(card: NewSrsCard, groupId: number | null = null): Promise<SrsCard> {
  const message: AddToSrsRequestMessage = { type: 'addToSrs', card, groupId };
  const response = (await browser.runtime.sendMessage(message)) as AddToSrsResponseMessage | undefined;
  if (!response?.card) throw new Error(response?.error ?? 'Could not add the card to the review queue.');
  return response.card;
}

export async function requestDueSrsCount(): Promise<number> {
  const message: GetDueSrsCountRequestMessage = { type: 'getDueSrsCount' };
  const response = (await browser.runtime.sendMessage(message)) as GetDueSrsCountResponseMessage | undefined;
  return response?.count ?? 0;
}

export async function requestDueSrsCards(limit: number): Promise<SrsCard[]> {
  const message: GetDueSrsCardsRequestMessage = { type: 'getDueSrsCards', limit };
  const response = (await browser.runtime.sendMessage(message)) as GetDueSrsCardsResponseMessage | undefined;
  return response?.cards ?? [];
}

export async function requestReviewSrsCard(cardId: number, quality: ReviewQuality): Promise<SrsCard | null> {
  const message: ReviewSrsCardRequestMessage = { type: 'reviewSrsCard', cardId, quality };
  const response = (await browser.runtime.sendMessage(message)) as ReviewSrsCardResponseMessage | undefined;
  return response?.card ?? null;
}

/** Every word in the mini-SRS list, newest first; `null` if it couldn't be read. */
export async function requestAllSrsCards(): Promise<SrsCard[] | null> {
  const message: GetAllSrsCardsRequestMessage = { type: 'getAllSrsCards' };
  const response = (await browser.runtime.sendMessage(message)) as GetAllSrsCardsResponseMessage | undefined;
  return response?.cards ?? null;
}

/** True only if the card existed and was deleted. */
export async function requestDeleteSrsCard(cardId: number): Promise<boolean> {
  const message: DeleteSrsCardRequestMessage = { type: 'deleteSrsCard', cardId };
  const response = (await browser.runtime.sendMessage(message)) as DeleteSrsCardResponseMessage | undefined;
  return response?.deleted ?? false;
}

/** Meanings of random common dictionary words - wrong answers for multiple choice. Empty (not an error) if the dictionary isn't ready. */
export async function requestRandomGlosses(count: number): Promise<string[]> {
  const message: GetRandomGlossesRequestMessage = { type: 'getRandomGlosses', count };
  const response = (await browser.runtime.sendMessage(message)) as GetRandomGlossesResponseMessage | undefined;
  return response?.glosses ?? [];
}

/** The full dictionary entry behind a saved word (all senses and grammar tags); null if it's gone or the dictionary isn't ready. */
export async function requestEntry(entryId: number): Promise<DictionaryEntry | null> {
  const message: GetEntryRequestMessage = { type: 'getEntry', entryId };
  const response = (await browser.runtime.sendMessage(message)) as GetEntryResponseMessage | undefined;
  return response?.entry ?? null;
}

/** Tatoeba example sentences for a dictionary entry (bundled, offline); empty if it has none or they couldn't be loaded. */
export async function requestExamples(entryId: number, limit: number): Promise<ExampleSentence[]> {
  const message: GetExamplesRequestMessage = { type: 'getExamples', entryId, limit };
  const response = (await browser.runtime.sendMessage(message)) as GetExamplesResponseMessage | undefined;
  return response?.examples ?? [];
}

/** On/kun readings and meanings (KANJIDIC2) of the kanji in `text`; empty if there are none or the data couldn't be loaded. */
export async function requestKanji(text: string): Promise<KanjiInfo[]> {
  const message: GetKanjiRequestMessage = { type: 'getKanji', text };
  const response = (await browser.runtime.sendMessage(message)) as GetKanjiResponseMessage | undefined;
  return response?.kanji ?? [];
}

/** Runs a word-group operation in the background; throws if it failed, so callers can show an error. */
export async function requestSrsGroups<O extends SrsGroupOperation>(operation: O): Promise<SrsGroupResults[O['op']]> {
  const message = { type: 'srsGroups', ...operation } as SrsGroupRequestMessage;
  const response = (await browser.runtime.sendMessage(message)) as SrsGroupResponseMessage | undefined;
  if (!response?.ok) throw new Error('Could not update your word groups.');
  return response.result as SrsGroupResults[O['op']];
}

export async function requestGenerateExamples(headword: string, reading: string, gloss: string): Promise<GenerateExamplesResult> {
  const message: GenerateExamplesRequestMessage = { type: 'generateExamples', headword, reading, gloss };
  const response = (await browser.runtime.sendMessage(message)) as GenerateExamplesResponseMessage | undefined;
  return response?.result ?? { ok: false, reason: 'unreachable' };
}

/** Every saved word and group, for a backup file. `null` if the export failed. */
export async function requestExportSrsData(): Promise<SrsBackup | null> {
  const message: ExportSrsDataRequestMessage = { type: 'exportSrsData' };
  const response = (await browser.runtime.sendMessage(message)) as ExportSrsDataResponseMessage | undefined;
  return response?.backup ?? null;
}

/** Merges a backup file into the saved words and groups. */
export async function requestImportSrsData(data: unknown): Promise<ImportResult> {
  const message: ImportSrsDataRequestMessage = { type: 'importSrsData', data };
  const response = (await browser.runtime.sendMessage(message)) as ImportSrsDataResponseMessage | undefined;
  return response?.result ?? { ok: false, reason: 'failed' };
}

/**
 * Registers the background-side handler for every `ExtensionMessage` variant.
 * Each incoming message is first checked by utils/message-guard.ts: a
 * malformed one, one from another extension, or one a content script has no
 * business sending is answered with `undefined` - the same "no answer"
 * every `request*()` helper above already maps to its failure value.
 */
export function registerMessageHandlers(handlers: MessageHandlers): void {
  const extensionOrigin = browser.runtime.getURL('/');
  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    const message = parseMessage(raw);
    if (!message || !isAllowedSender(message, sender, browser.runtime.id, extensionOrigin)) {
      console.warn('Ignored a message that failed validation:', (raw as { type?: unknown } | null)?.type);
      sendResponse(undefined);
      return undefined;
    }
    switch (message.type) {
      case 'lookup':
        handlers
          .lookup(message.text, message.cursorIndex)
          .then((match) => sendResponse({ match } satisfies LookupResponseMessage))
          .catch(() => sendResponse({ match: null } satisfies LookupResponseMessage));
        return true; // keep the message channel open for the async sendResponse above
      case 'addToAnki':
        handlers
          .addToAnki(message.card)
          .then((result) => sendResponse({ result } satisfies AddToAnkiResponseMessage))
          .catch(() => sendResponse({ result: { ok: false, reason: 'unreachable' } } satisfies AddToAnkiResponseMessage));
        return true;
      case 'getDictionaryCount':
        handlers
          .getDictionaryCount()
          .then((count) => sendResponse({ count } satisfies GetDictionaryCountResponseMessage))
          .catch(() => sendResponse({ count: 0 } satisfies GetDictionaryCountResponseMessage));
        return true;
      case 'addToSrs':
        handlers
          .addToSrs(message.card, message.groupId ?? null)
          .then((card) => sendResponse({ card } satisfies AddToSrsResponseMessage))
          .catch((error: unknown) => {
            console.error('addToSrs failed:', error);
            // Must still respond on failure (card: null), same as every other
            // case - otherwise the sender's sendMessage promise never settles
            // (it does not resolve to undefined, and does not reject either)
            // and the caller hangs forever instead of seeing an error. The
            // real error message rides along so the caller isn't stuck with
            // one generic string for every possible failure.
            sendResponse({
              card: null,
              error: error instanceof Error ? error.message : undefined,
            } satisfies AddToSrsResponseMessage);
          });
        return true;
      case 'getDueSrsCount':
        handlers
          .getDueSrsCount()
          .then((count) => sendResponse({ count } satisfies GetDueSrsCountResponseMessage))
          .catch(() => sendResponse({ count: 0 } satisfies GetDueSrsCountResponseMessage));
        return true;
      case 'getDueSrsCards':
        handlers
          .getDueSrsCards(message.limit)
          .then((cards) => sendResponse({ cards } satisfies GetDueSrsCardsResponseMessage))
          .catch(() => sendResponse({ cards: [] } satisfies GetDueSrsCardsResponseMessage));
        return true;
      case 'reviewSrsCard':
        handlers
          .reviewSrsCard(message.cardId, message.quality)
          .then((card) => sendResponse({ card } satisfies ReviewSrsCardResponseMessage))
          .catch(() => sendResponse({ card: null } satisfies ReviewSrsCardResponseMessage));
        return true;
      case 'getAllSrsCards':
        handlers
          .getAllSrsCards()
          .then((cards) => sendResponse({ cards } satisfies GetAllSrsCardsResponseMessage))
          .catch(() => sendResponse({ cards: null } satisfies GetAllSrsCardsResponseMessage));
        return true;
      case 'deleteSrsCard':
        handlers
          .deleteSrsCard(message.cardId)
          .then((deleted) => sendResponse({ deleted } satisfies DeleteSrsCardResponseMessage))
          .catch(() => sendResponse({ deleted: false } satisfies DeleteSrsCardResponseMessage));
        return true;
      case 'getRandomGlosses':
        handlers
          .getRandomGlosses(message.count)
          .then((glosses) => sendResponse({ glosses } satisfies GetRandomGlossesResponseMessage))
          .catch(() => sendResponse({ glosses: [] } satisfies GetRandomGlossesResponseMessage));
        return true;
      case 'getKanji':
        handlers
          .getKanji(message.text)
          .then((kanji) => sendResponse({ kanji } satisfies GetKanjiResponseMessage))
          .catch(() => sendResponse({ kanji: [] } satisfies GetKanjiResponseMessage));
        return true;
      case 'getExamples':
        handlers
          .getExamples(message.entryId, message.limit)
          .then((examples) => sendResponse({ examples } satisfies GetExamplesResponseMessage))
          .catch(() => sendResponse({ examples: [] } satisfies GetExamplesResponseMessage));
        return true;
      case 'getEntry':
        handlers
          .getEntry(message.entryId)
          .then((entry) => sendResponse({ entry } satisfies GetEntryResponseMessage))
          .catch(() => sendResponse({ entry: null } satisfies GetEntryResponseMessage));
        return true;
      case 'srsGroups': {
        const { type: _type, ...operation } = message;
        handlers
          .srsGroups(operation)
          .then((result) => sendResponse({ ok: true, result } satisfies SrsGroupResponseMessage))
          .catch((error: unknown) => {
            console.error('srsGroups failed:', error);
            sendResponse({ ok: false } satisfies SrsGroupResponseMessage);
          });
        return true;
      }
      case 'generateExamples':
        handlers
          .generateExamples(message.headword, message.reading, message.gloss)
          .then((result) => sendResponse({ result } satisfies GenerateExamplesResponseMessage))
          .catch(() => sendResponse({ result: { ok: false, reason: 'unreachable' } } satisfies GenerateExamplesResponseMessage));
        return true;
      case 'exportSrsData':
        handlers
          .exportSrsData()
          .then((backup) => sendResponse({ backup } satisfies ExportSrsDataResponseMessage))
          .catch((error: unknown) => {
            console.error('exportSrsData failed:', error);
            sendResponse({ backup: null } satisfies ExportSrsDataResponseMessage);
          });
        return true;
      case 'importSrsData':
        handlers
          .importSrsData(message.data)
          .then((result) => sendResponse({ result } satisfies ImportSrsDataResponseMessage))
          .catch((error: unknown) => {
            console.error('importSrsData failed:', error);
            sendResponse({ result: { ok: false, reason: 'failed' } } satisfies ImportSrsDataResponseMessage);
          });
        return true;
    }
  });
}
