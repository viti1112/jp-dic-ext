import type { AnkiCard } from './anki.ts';
import type { ExtensionMessage, SrsGroupOperation } from './messaging.ts';
import { MAX_EXAMPLES_PER_WORD } from './examples/store.ts';
import { createCard } from './srs/scheduler.ts';
import type { NewSrsCard, ReviewQuality } from './srs/types.ts';

/**
 * Runtime checks for what reaches the background. TypeScript types vanish at
 * runtime, and every content script runs inside arbitrary web pages - so the
 * background validates each message's shape, bounds its sizes and counts,
 * and only lets content scripts send the few messages they actually need.
 */

const MAX_LOOKUP_TEXT = 200;
const MAX_WORD_TEXT = 2_000;
const MAX_SHORT_TEXT = 200;
const MAX_ANKI_FIELD = 10_000;
const MAX_ANKI_FIELDS = 20;
const MAX_ANKI_TAGS = 20;
export const MAX_RANDOM_GLOSSES = 50;
export const MAX_DUE_CARDS = 500;

const REVIEW_QUALITIES: readonly ReviewQuality[] = ['again', 'hard', 'good', 'easy'];

type Raw = Record<string, unknown>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoundedString(value: unknown, max: number, allowEmpty = true): value is string {
  return typeof value === 'string' && value.length <= max && (allowEmpty || value.length > 0);
}

function isId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function clampCount(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(max, Math.max(0, Math.floor(value)));
}

function parseLookup(raw: Raw): ExtensionMessage | null {
  const { text, cursorIndex } = raw;
  if (!isBoundedString(text, MAX_LOOKUP_TEXT)) return null;
  if (typeof cursorIndex !== 'number' || !Number.isInteger(cursorIndex) || cursorIndex < 0 || cursorIndex > text.length) return null;
  return { type: 'lookup', text, cursorIndex };
}

function parseAnkiCard(raw: unknown): AnkiCard | null {
  if (!isRecord(raw) || !isRecord(raw.fields)) return null;
  const { deckName, modelName, fields, tags = [] } = raw;
  if (!isBoundedString(deckName, MAX_SHORT_TEXT) || !isBoundedString(modelName, MAX_SHORT_TEXT)) return null;
  const entries = Object.entries(fields as Raw);
  if (entries.length > MAX_ANKI_FIELDS || !entries.every(([, v]) => isBoundedString(v, MAX_ANKI_FIELD))) return null;
  if (!Array.isArray(tags) || tags.length > MAX_ANKI_TAGS || !tags.every((t) => isBoundedString(t, MAX_SHORT_TEXT))) return null;
  return { deckName, modelName, fields: Object.fromEntries(entries) as Record<string, string>, tags: tags as string[] };
}

/** A brand-new card is rebuilt from the word itself: scheduling always starts fresh, whatever the sender claims. */
function parseNewCard(raw: unknown): NewSrsCard | null {
  if (!isRecord(raw)) return null;
  const { entryId, headword, reading, glosses } = raw;
  if (typeof entryId !== 'number' || !Number.isSafeInteger(entryId)) return null;
  if (!isBoundedString(headword, MAX_WORD_TEXT, false) || !isBoundedString(reading, MAX_WORD_TEXT) || !isBoundedString(glosses, MAX_WORD_TEXT)) {
    return null;
  }
  return createCard(entryId, headword, reading, glosses);
}

function parseAddToSrs(raw: Raw): ExtensionMessage | null {
  const card = parseNewCard(raw.card);
  const groupId = raw.groupId ?? null;
  if (!card || (groupId !== null && !isId(groupId))) return null;
  return { type: 'addToSrs', card, groupId };
}

function parseGroupOperation(raw: Raw): SrsGroupOperation | null {
  switch (raw.op) {
    case 'list':
      return { op: 'list' };
    case 'create':
      return isBoundedString(raw.name, MAX_SHORT_TEXT) ? { op: 'create', name: raw.name } : null;
    case 'delete':
    case 'cards':
      return isId(raw.groupId) ? { op: raw.op, groupId: raw.groupId } : null;
    case 'addCard':
    case 'removeCard':
      return isId(raw.cardId) && isId(raw.groupId) ? { op: raw.op, cardId: raw.cardId, groupId: raw.groupId } : null;
    default:
      return null;
  }
}

function parseGenerateExamples(raw: Raw): ExtensionMessage | null {
  const { headword, reading, gloss } = raw;
  if (!isBoundedString(headword, MAX_SHORT_TEXT, false) || !isBoundedString(reading, MAX_SHORT_TEXT) || !isBoundedString(gloss, MAX_WORD_TEXT)) {
    return null;
  }
  return { type: 'generateExamples', headword, reading, gloss };
}

/** The message, checked and normalized - or `null` if it isn't a well-formed message this extension sends. */
export function parseMessage(raw: unknown): ExtensionMessage | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'lookup':
      return parseLookup(raw);
    case 'addToAnki': {
      const card = parseAnkiCard(raw.card);
      return card ? { type: 'addToAnki', card } : null;
    }
    case 'addToSrs':
      return parseAddToSrs(raw);
    case 'getDictionaryCount':
    case 'getDueSrsCount':
    case 'getAllSrsCards':
    case 'exportSrsData':
      return { type: raw.type };
    case 'getDueSrsCards': {
      const limit = clampCount(raw.limit, MAX_DUE_CARDS);
      return limit === null ? null : { type: 'getDueSrsCards', limit };
    }
    case 'getRandomGlosses': {
      const count = clampCount(raw.count, MAX_RANDOM_GLOSSES);
      return count === null ? null : { type: 'getRandomGlosses', count };
    }
    case 'reviewSrsCard':
      return isId(raw.cardId) && REVIEW_QUALITIES.includes(raw.quality as ReviewQuality)
        ? { type: 'reviewSrsCard', cardId: raw.cardId, quality: raw.quality as ReviewQuality }
        : null;
    case 'deleteSrsCard':
      return isId(raw.cardId) ? { type: 'deleteSrsCard', cardId: raw.cardId } : null;
    case 'getEntry':
      return isId(raw.entryId) ? { type: 'getEntry', entryId: raw.entryId } : null;
    case 'getKanji':
      return isBoundedString(raw.text, MAX_SHORT_TEXT, false) ? { type: 'getKanji', text: raw.text } : null;
    case 'getExamples': {
      const limit = clampCount(raw.limit, MAX_EXAMPLES_PER_WORD);
      return isId(raw.entryId) && limit !== null ? { type: 'getExamples', entryId: raw.entryId, limit } : null;
    }
    case 'srsGroups': {
      const operation = parseGroupOperation(raw);
      return operation ? { type: 'srsGroups', ...operation } : null;
    }
    case 'generateExamples':
      return parseGenerateExamples(raw);
    case 'importSrsData':
      // The payload is a whole backup file; utils/srs/backup.ts validates every record in it.
      return { type: 'importSrsData', data: raw.data };
    default:
      return null;
  }
}

/** What a content script (running inside a web page) may ask the background for - nothing that reads back, edits or deletes saved words. */
function isContentScriptMessage(message: ExtensionMessage): boolean {
  switch (message.type) {
    case 'lookup':
    case 'addToAnki':
    case 'addToSrs':
    case 'generateExamples':
    case 'getExamples': // bundled dictionary data, nothing of the user's
    case 'getKanji':
      return true;
    case 'srsGroups':
      return message.op === 'list';
    default:
      return false;
  }
}

export interface MessageSenderInfo {
  id?: string;
  url?: string;
  tab?: unknown;
}

/**
 * Only this extension may message its background; of its senders, only its
 * own pages (popup, options, review) get the full set of messages. A content
 * script's sender URL is the web page it runs in.
 */
export function isAllowedSender(message: ExtensionMessage, sender: MessageSenderInfo, extensionId: string, extensionOrigin: string): boolean {
  if (sender.id !== extensionId) return false;
  const isExtensionPage = sender.url !== undefined ? sender.url.startsWith(extensionOrigin) : sender.tab === undefined;
  return isExtensionPage || isContentScriptMessage(message);
}
