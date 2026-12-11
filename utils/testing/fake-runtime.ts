import { vi } from 'vitest';

/**
 * A stand-in for `browser.runtime` in unit tests: `sendMessage()` hands the
 * message to whatever `onMessage` listener `registerMessageHandlers()`
 * registered - the real one, with its real validation - as if it came from
 * `sender`, and resolves with what the listener answers.
 */
export const EXTENSION_ID = 'test-extension';
export const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}/`;

type Listener = (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => boolean | undefined;

export interface FakeRuntime {
  id: string;
  getURL: (path: string) => string;
  onMessage: { addListener: (listener: Listener) => void };
  sendMessage: (message: unknown) => Promise<unknown>;
  /** Who the next messages appear to come from; defaults to the review page. */
  sender: { id?: string; url?: string; tab?: unknown };
  listeners: Listener[];
}

export function createFakeRuntime(): FakeRuntime {
  const runtime: FakeRuntime = {
    id: EXTENSION_ID,
    getURL: (path) => `${EXTENSION_ORIGIN}${path.replace(/^\//, '')}`,
    listeners: [],
    sender: { id: EXTENSION_ID, url: `${EXTENSION_ORIGIN}review.html`, tab: { id: 1 } },
    onMessage: { addListener: (listener) => void runtime.listeners.push(listener) },
    sendMessage: vi.fn(
      (message: unknown) =>
        new Promise((resolve) => {
          const listener = runtime.listeners[0];
          if (!listener) {
            resolve(undefined);
            return;
          }
          let answered = false;
          const keepOpen = listener(message, runtime.sender, (response) => {
            answered = true;
            resolve(response);
          });
          if (!keepOpen && !answered) resolve(undefined);
        }),
    ),
  };
  return runtime;
}

type ChangeListener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void;

export interface FakeStorageArea {
  data: Map<string, unknown>;
  get: (key: string) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
}

export interface FakeStorage {
  sync: FakeStorageArea;
  local: FakeStorageArea;
  onChanged: { addListener: (listener: ChangeListener) => void; removeListener: (listener: ChangeListener) => void };
  listeners: ChangeListener[];
}

/** A stand-in for `browser.storage`: two in-memory areas that announce every write to `onChanged` listeners, like the real one. */
export function createFakeStorage(): FakeStorage {
  const listeners: ChangeListener[] = [];
  const area = (name: string): FakeStorageArea => {
    const data = new Map<string, unknown>();
    return {
      data,
      get: async (key) => ({ [key]: data.get(key) }),
      set: async (items) => {
        const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
        for (const [key, value] of Object.entries(items)) {
          changes[key] = { oldValue: data.get(key), newValue: value };
          data.set(key, value);
        }
        for (const listener of listeners) listener(changes, name);
      },
    };
  };
  return {
    sync: area('sync'),
    local: area('local'),
    onChanged: {
      addListener: (l) => void listeners.push(l),
      removeListener: (l) => {
        const index = listeners.indexOf(l);
        if (index >= 0) listeners.splice(index, 1);
      },
    },
    listeners,
  };
}
