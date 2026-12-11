// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { registerMessageHandlers } from '@/utils/messaging.ts';
import { addCardIfNew, getAllCards, getDueCards, openSrsDB, type SrsDB } from '@/utils/srs/db.ts';
import { runGroupOperation } from '@/utils/srs/group-operations.ts';
import { createCard } from '@/utils/srs/scheduler.ts';
import type { FakeRuntime } from '@/utils/testing/fake-runtime.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeRuntime, createFakeStorage } = await import('@/utils/testing/fake-runtime.ts');
  return { browser: { runtime: createFakeRuntime(), storage: createFakeStorage() } };
});

const runtime = browser.runtime as unknown as FakeRuntime;
let db: SrsDB;

beforeEach(async () => {
  db = await openSrsDB(`test-review-main-${Math.random()}`);
  runtime.listeners.length = 0;
  registerMessageHandlers({
    getAllSrsCards: async () => getAllCards(db),
    getDueSrsCards: async (limit: number) => getDueCards(db, limit),
    getRandomGlosses: async () => [],
    srsGroups: async (operation: never) => runGroupOperation(db, operation),
  } as never);
  await addCardIfNew(db, createCard(1, '読む', 'よむ', 'to read', 0));
  await addCardIfNew(db, createCard(2, '水', 'みず', 'water', 0));
  vi.resetModules();
  document.body.innerHTML = '<div id="app"></div>';
  location.hash = '';
});

const activeTab = () => document.querySelector('.tabs a[aria-current="page"]')?.getAttribute('data-route');

describe('review page', () => {
  it('opens on the review, shows the word count, and switches views by hash', async () => {
    await import('./main.ts');
    expect(activeTab()).toBe('due');
    await vi.waitFor(() => expect(document.querySelector('#words-count')!.textContent).toBe('2'));
    await vi.waitFor(() => expect(document.querySelector('.choice-btn')).not.toBeNull());

    location.hash = '#words';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(activeTab()).toBe('words');
    await vi.waitFor(() => expect(document.querySelectorAll('.word-row')).toHaveLength(2));

    location.hash = '#groups';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await vi.waitFor(() => expect(document.querySelector('.group-form')).not.toBeNull());

    location.hash = '#group/42';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(activeTab()).toBe('groups'); // a single group lives under Groups
    await vi.waitFor(() => expect(document.body.textContent).toContain('This group doesn’t exist any more.'));

    location.hash = '#pro';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(document.querySelector('.page')!.classList.contains('is-wide')).toBe(true);
    await vi.waitFor(() => expect(document.querySelector('.plan-pro')).not.toBeNull());
    expect(document.querySelector('#plan-pill')!.textContent).toBe('Go Pro');
    document.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#plan-pill')!.textContent).toBe('Pro'));

    location.hash = '#practice';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(activeTab()).toBe('practice');
    expect(document.querySelector('.page')!.classList.contains('is-wide')).toBe(false);
    expect(document.querySelectorAll('.tabs a[aria-current]')).toHaveLength(1);
  });
});
