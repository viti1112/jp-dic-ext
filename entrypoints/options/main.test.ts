// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { registerMessageHandlers } from '@/utils/messaging.ts';
import type { FakeRuntime, FakeStorage } from '@/utils/testing/fake-runtime.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeRuntime, createFakeStorage } = await import('@/utils/testing/fake-runtime.ts');
  return { browser: { runtime: createFakeRuntime(), storage: createFakeStorage() } };
});

const runtime = browser.runtime as unknown as FakeRuntime;
const storage = browser.storage as unknown as FakeStorage;
const $ = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

async function openOptionsPage() {
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
  await import('./main.ts');
  await vi.waitFor(() => expect($('#dict-count').textContent).not.toBe('…'));
}

beforeEach(() => {
  storage.sync.data.clear();
  storage.local.data.clear();
  runtime.listeners.length = 0;
  runtime.sender = { id: runtime.id, url: runtime.getURL('/options.html') };
  registerMessageHandlers({ getDictionaryCount: async () => 219375 } as never);
});

describe('options page', () => {
  it('shows the saved settings and the dictionary size', async () => {
    storage.sync.data.set('settings', { activationMode: 'alt', deckName: 'Kanji', reviewBackend: 'anki' });
    storage.local.data.set('claudeApiKey', 'sk-ant-test');
    await openOptionsPage();
    await vi.waitFor(() => expect($<HTMLInputElement>('#deck-input').value).toBe('Kanji'));
    expect($('#activation-segmented .active').textContent).toBe('Alt');
    expect($('#backend-segmented .active').textContent).toBe('Anki');
    expect($<HTMLInputElement>('#claude-key-input').value).toBe('sk-ant-test');
    expect($('#dict-count').textContent).toBe('219,375 entries');
    expect($('#export-words')).not.toBeNull(); // the backup section is on the page
  });

  it('saves the activation key and flashcard mode when a segment is clicked', async () => {
    await openOptionsPage();
    $<HTMLButtonElement>('#activation-segmented [data-mode="always"]').click();
    $<HTMLButtonElement>('#backend-segmented [data-backend="anki"]').click();
    await vi.waitFor(() => expect(storage.sync.data.get('settings')).toMatchObject({ activationMode: 'always', reviewBackend: 'anki' }));
    expect($('#activation-segmented .active').textContent).toBe('Always');
  });

  it('saves a deck name, and puts the last saved one back if the field is cleared', async () => {
    await openOptionsPage();
    const deck = $<HTMLInputElement>('#deck-input');
    deck.value = '  Mining  ';
    deck.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(storage.sync.data.get('settings')).toMatchObject({ deckName: 'Mining' }));
    deck.value = '   ';
    deck.dispatchEvent(new Event('change'));
    expect(deck.value).toBe('Mining');
  });

  it('saves or removes the API key on this device only, and can show it', async () => {
    await openOptionsPage();
    const key = $<HTMLInputElement>('#claude-key-input');
    key.value = 'sk-ant-new';
    key.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('#claude-key-hint').textContent).toBe('Saved.'));
    expect(storage.local.data.get('claudeApiKey')).toBe('sk-ant-new');
    expect(storage.sync.data.has('claudeApiKey')).toBe(false);

    key.value = '';
    key.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('#claude-key-hint').textContent).toContain('Key removed'));

    $<HTMLButtonElement>('#toggle-key-visibility').click();
    expect(key.type).toBe('text');
    expect($('#toggle-key-visibility').textContent).toBe('Hide');
  });
});
