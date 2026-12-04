import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, getSettings, onSettingsChanged, updateSettings } from './settings.ts';
import type { FakeStorage } from './testing/fake-runtime.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeStorage } = await import('./testing/fake-runtime.ts');
  return { browser: { storage: createFakeStorage() } };
});

const storage = browser.storage as unknown as FakeStorage;

beforeEach(() => {
  storage.sync.data.clear();
  storage.local.data.clear();
  storage.listeners.length = 0;
});

describe('updateSettings', () => {
  it('saves a change on top of the current settings and returns the result', async () => {
    const next = await updateSettings({ activationMode: 'alt' });
    expect(next).toEqual({ ...DEFAULT_SETTINGS, activationMode: 'alt' });
    await updateSettings({ srsGroupId: 4 });
    expect(await getSettings()).toEqual({ ...DEFAULT_SETTINGS, activationMode: 'alt', srsGroupId: 4 });
  });
});

describe('overlapping updates', () => {
  it('keeps both changes when two updates are made at once', async () => {
    await Promise.all([updateSettings({ activationMode: 'always' }), updateSettings({ reviewBackend: 'anki' })]);
    expect(await getSettings()).toMatchObject({ activationMode: 'always', reviewBackend: 'anki' });
  });

  it('a failed write doesn’t block later ones', async () => {
    const set = storage.sync.set;
    storage.sync.set = vi.fn().mockRejectedValueOnce(new Error('quota'));
    await expect(updateSettings({ deckName: 'A' })).rejects.toThrow('quota');
    storage.sync.set = set;
    await updateSettings({ deckName: 'B' });
    expect(await getSettings()).toMatchObject({ deckName: 'B' });
  });
});

describe('onSettingsChanged', () => {
  it('reports each settings change, already sanitized', async () => {
    const seen: unknown[] = [];
    onSettingsChanged((settings) => seen.push(settings));
    await updateSettings({ reviewBackend: 'anki' });
    await storage.sync.set({ settings: { activationMode: 'ctrl' } });
    expect(seen).toEqual([{ ...DEFAULT_SETTINGS, reviewBackend: 'anki' }, DEFAULT_SETTINGS]);
  });

  it('ignores other keys and the local storage area', async () => {
    const callback = vi.fn();
    onSettingsChanged(callback);
    await storage.sync.set({ somethingElse: 1 });
    await storage.local.set({ settings: { activationMode: 'alt' } });
    expect(callback).not.toHaveBeenCalled();
  });
});
