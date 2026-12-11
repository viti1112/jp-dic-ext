// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import type { DictionaryEntry } from '@/utils/dictionary/types.ts';
import type { JlptFile } from '@/utils/jlpt/levels.ts';
import { registerMessageHandlers } from '@/utils/messaging.ts';
import { addCardIfNew, getAllCards, openSrsDB, type SrsDB } from '@/utils/srs/db.ts';
import { runGroupOperation } from '@/utils/srs/group-operations.ts';
import { getSubscription, startTestSubscription } from '@/utils/subscription.ts';
import type { NewSrsCard } from '@/utils/srs/types.ts';
import type { FakeRuntime, FakeStorage } from '@/utils/testing/fake-runtime.ts';
import { resetJlptCache, showCourses } from './courses-view.ts';
import { formatPrice, showPro } from './pro-view.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeRuntime, createFakeStorage } = await import('@/utils/testing/fake-runtime.ts');
  return { browser: { runtime: createFakeRuntime(), storage: createFakeStorage() } };
});

const runtime = browser.runtime as unknown as FakeRuntime;
const storage = browser.storage as unknown as FakeStorage;
const always = () => true;
const FILE: JlptFile = { levels: { n5: [1, 2, 3], n4: [4], n3: [5], n2: [6], n1: [7] } };
const entry = (id: number): DictionaryEntry => ({ id, kanji: [`語${id}`], readings: [`ご${id}`], priority: [], senses: [{ pos: ['n'], glosses: [`word ${id}`] }] });
let db: SrsDB;
let jlptResponse: () => Response;
let addFails = false;

beforeEach(async () => {
  db = await openSrsDB(`test-pro-views-${Math.random()}`);
  runtime.listeners.length = 0;
  storage.local.data.clear();
  storage.listeners.length = 0;
  addFails = false;
  resetJlptCache();
  jlptResponse = () => new Response(JSON.stringify(FILE));
  vi.stubGlobal('fetch', vi.fn(async () => jlptResponse()));
  registerMessageHandlers({
    addToSrs: async (card: NewSrsCard, groupId: number | null) => {
      if (addFails) throw new Error('disk full');
      return addCardIfNew(db, card, groupId);
    },
    getAllSrsCards: async () => getAllCards(db),
    srsGroups: async (operation: never) => runGroupOperation(db, operation),
    getEntry: async (id: number) => entry(id),
  } as never);
  document.body.innerHTML = '<div id="content"></div>';
});

const content = () => document.querySelector('#content')!;
const card = (level: string) => content().querySelector<HTMLLIElement>(`.course-card[data-level="${level}"]`)!;

describe('showCourses', () => {
  it('lists every level, with only N5 open on Free', async () => {
    await showCourses(always, vi.fn());
    expect([...content().querySelectorAll('.course-card')].map((el) => el.getAttribute('data-level'))).toEqual(['n5', 'n4', 'n3', 'n2', 'n1']);
    expect(card('n5').classList.contains('is-locked')).toBe(false);
    expect(card('n5').querySelector('[data-batch]')).toBeNull(); // Free: fixed batch
    expect(card('n4').classList.contains('is-locked')).toBe(true);
    expect(card('n4').querySelector('.unlock-btn')!.getAttribute('href')).toBe('#pro');
    expect(content().querySelector('.pro-callout')).not.toBeNull();
    expect(fetch).toHaveBeenCalledWith('chrome-extension://test-extension/jlpt/jlpt.json');
  });

  it('starts a course: adds the words to a JLPT group and shows the progress', async () => {
    const onWordsChanged = vi.fn();
    await showCourses(always, onWordsChanged);
    card('n5').querySelector<HTMLButtonElement>('[data-action="add"]')!.click();
    await vi.waitFor(() => expect(card('n5').querySelector('.course-done')).not.toBeNull());
    expect(card('n5').querySelector('.course-status')!.textContent).toBe('3 words added — they’re waiting in Review.');
    expect(card('n5').querySelector('.course-stats')!.textContent).toContain('3 added');
    expect(card('n5').querySelector('a[href^="#practice/"]')).not.toBeNull();
    expect((await getAllCards(db)).map((c) => c.headword).sort()).toEqual(['語1', '語2', '語3']);
    expect(onWordsChanged).toHaveBeenCalledOnce();
  });

  it('opens every level and the batch size choice on Pro', async () => {
    await startTestSubscription('monthly');
    await showCourses(always, vi.fn());
    expect(content().querySelector('.is-locked')).toBeNull();
    expect(content().querySelector('.pro-callout')).toBeNull();
    card('n1').querySelector<HTMLButtonElement>('[data-action="add"]')!.click();
    await vi.waitFor(() => expect(card('n1').querySelector('.course-status')!.textContent).toBe('1 word added — they’re waiting in Review.'));
  });

  it('says so when adding fails, and lets the user retry', async () => {
    await showCourses(always, vi.fn());
    addFails = true;
    const button = card('n5').querySelector<HTMLButtonElement>('[data-action="add"]')!;
    button.click();
    await vi.waitFor(() => expect(card('n5').querySelector('.course-status')!.textContent).toBe('Couldn’t add the words — please try again.'));
    expect(button.disabled).toBe(false);
  });

  it('shows a load error when the lists are missing, and retries next time', async () => {
    jlptResponse = () => new Response('', { status: 500 });
    await showCourses(always, vi.fn());
    expect(content().textContent).toContain('Couldn’t load the courses');
    jlptResponse = () => new Response(JSON.stringify(FILE));
    await showCourses(always, vi.fn());
    expect(content().querySelectorAll('.course-card')).toHaveLength(5);
  });

  it('draws nothing if the user already left', async () => {
    await showCourses(() => false, vi.fn());
    expect(content().innerHTML).toBe('');
  });
});

describe('showPro', () => {
  it('offers both plans on Free, yearly first, and switches the price with the toggle', async () => {
    await showPro(always, vi.fn());
    expect(content().querySelector('.test-ribbon')!.textContent).toContain('Test mode');
    expect(content().querySelector('.plan-pro .plan-amount')!.textContent).toBe('$39.99');
    content().querySelector<HTMLButtonElement>('[data-billing="monthly"]')!.click();
    expect(content().querySelector('.plan-pro .plan-amount')!.textContent).toBe('$4.99');
    expect(content().querySelector('[data-billing="monthly"]')!.getAttribute('aria-checked')).toBe('true');
    expect(content().querySelector('.manage-panel')).toBeNull();
  });

  it('subscribes through the test checkout without asking for any card details', async () => {
    const onPlanChanged = vi.fn();
    await showPro(always, onPlanChanged);
    content().querySelector<HTMLButtonElement>('[data-action="checkout"]')!.click();
    const dialog = content().querySelector('.checkout')!;
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.querySelector('input')).toBeNull();
    expect(dialog.textContent).toContain('No payment is taken');
    dialog.querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    await vi.waitFor(() => expect(content().querySelector('.welcome-banner')).not.toBeNull());
    expect(await getSubscription()).toMatchObject({ plan: 'pro', billing: 'yearly' });
    expect(onPlanChanged).toHaveBeenCalledOnce();
    expect(content().querySelector('.manage-line')!.textContent).toContain('Yearly plan');
  });

  it('switches billing, cancels, resumes and ends the test subscription', async () => {
    await startTestSubscription('monthly');
    await showPro(always, vi.fn());
    expect(content().querySelector('.billing-toggle')).toBeNull();
    const click = async (action: string, check: () => void) => {
      content().querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
      await vi.waitFor(check);
    };
    await click('switch', () => expect(content().querySelector('.manage-line')!.textContent).toContain('Yearly plan'));
    await click('cancel', () => expect(content().querySelector('.manage-line')!.textContent).toContain('Pro ends on'));
    await click('resume', () => expect(content().querySelector('[data-action="cancel"]')).not.toBeNull());
    await click('end-test', () => expect(content().querySelector('[data-action="checkout"]')).not.toBeNull());
    expect(await getSubscription()).toBeNull();
  });

  it('shows an error when the plan can’t be changed', async () => {
    await showPro(always, vi.fn());
    const set = vi.spyOn(storage.local, 'set').mockRejectedValueOnce(new Error('quota'));
    content().querySelector<HTMLButtonElement>('[data-action="confirm"]')!.click();
    await vi.waitFor(() => expect(content().querySelector('[role="alert"]')!.textContent).toBe('Couldn’t update your plan — please try again.'));
    set.mockRestore();
  });

  it('shows a load error, or nothing if the user already left', async () => {
    const get = vi.spyOn(storage.local, 'get').mockRejectedValueOnce(new Error('broken'));
    await showPro(always, vi.fn());
    expect(content().textContent).toContain('Couldn’t load your plan');
    get.mockRestore();
    content().innerHTML = '';
    await showPro(() => false, vi.fn());
    expect(content().innerHTML).toBe('');
  });

  it('formats prices with cents', () => {
    expect(formatPrice(5)).toBe('$5.00');
  });
});
