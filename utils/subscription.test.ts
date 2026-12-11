import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import {
  cancelSubscription,
  endTestSubscription,
  getSubscription,
  getSubscriptionStatus,
  isPro,
  onSubscriptionChanged,
  parseSubscription,
  PRO_PRICES,
  resumeSubscription,
  startTestSubscription,
  subscriptionStatus,
  YEARLY_SAVING_PERCENT,
  type Subscription,
} from './subscription.ts';
import type { FakeStorage } from './testing/fake-runtime.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeStorage } = await import('./testing/fake-runtime.ts');
  return { browser: { storage: createFakeStorage() } };
});

const storage = browser.storage as unknown as FakeStorage;
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 1);

beforeEach(() => {
  storage.local.data.clear();
  storage.listeners.length = 0;
});

const monthly: Subscription = { plan: 'pro', billing: 'monthly', startedAt: T0, renewsAt: T0 + 30 * DAY, cancelledAt: null, testMode: true };

describe('prices', () => {
  it('makes yearly cheaper per month than monthly', () => {
    expect(PRO_PRICES.yearly.perMonth).toBeLessThan(PRO_PRICES.monthly.perMonth);
    expect(YEARLY_SAVING_PERCENT).toBe(33);
  });
});

describe('parseSubscription', () => {
  it('accepts a well-formed subscription', () => {
    expect(parseSubscription(monthly)).toEqual(monthly);
    expect(parseSubscription({ ...monthly, cancelledAt: T0 + DAY })).toEqual({ ...monthly, cancelledAt: T0 + DAY });
  });

  it('rejects anything malformed', () => {
    for (const raw of [null, undefined, 'pro', 5, { ...monthly, plan: 'gold' }, { ...monthly, billing: 'weekly' }, { ...monthly, renewsAt: 'soon' }, { ...monthly, startedAt: -1 }, { ...monthly, cancelledAt: 'x' }]) {
      expect(parseSubscription(raw)).toBeNull();
    }
  });
});

describe('subscriptionStatus', () => {
  it('is free without a subscription', () => {
    expect(subscriptionStatus(null, T0)).toEqual({ plan: 'free' });
  });

  it('is Pro until the renewal date, then renews by whole periods', () => {
    expect(subscriptionStatus(monthly, T0 + DAY)).toEqual({ plan: 'pro', billing: 'monthly', renewsAt: T0 + 30 * DAY, cancelling: false, testMode: true });
    expect(subscriptionStatus(monthly, T0 + 30 * DAY)).toMatchObject({ plan: 'pro', renewsAt: T0 + 60 * DAY });
    expect(subscriptionStatus(monthly, T0 + 75 * DAY)).toMatchObject({ plan: 'pro', renewsAt: T0 + 90 * DAY });
  });

  it('keeps a cancelled plan until the period ends, then drops to free', () => {
    const cancelled = { ...monthly, cancelledAt: T0 + DAY };
    expect(subscriptionStatus(cancelled, T0 + 29 * DAY)).toMatchObject({ plan: 'pro', cancelling: true });
    expect(subscriptionStatus(cancelled, T0 + 30 * DAY)).toEqual({ plan: 'free' });
  });
});

describe('test checkout', () => {
  it('starts, cancels, resumes and ends a subscription', async () => {
    expect(await isPro(T0)).toBe(false);
    const started = await startTestSubscription('yearly', T0);
    expect(started).toEqual({ plan: 'pro', billing: 'yearly', startedAt: T0, renewsAt: T0 + 365 * DAY, cancelledAt: null, testMode: true });
    expect(await getSubscription()).toEqual(started);
    expect(await isPro(T0 + DAY)).toBe(true);

    expect(await cancelSubscription(T0 + 2 * DAY)).toMatchObject({ cancelledAt: T0 + 2 * DAY });
    expect(await getSubscriptionStatus(T0 + 3 * DAY)).toMatchObject({ plan: 'pro', cancelling: true });
    expect(await isPro(T0 + 366 * DAY)).toBe(false);

    expect(await resumeSubscription(T0 + 4 * DAY)).toMatchObject({ cancelledAt: null });
    expect(await isPro(T0 + 366 * DAY)).toBe(true);

    await endTestSubscription();
    expect(await getSubscription()).toBeNull();
    expect(await isPro(T0)).toBe(false);
  });

  it('has nothing to cancel or resume on Free', async () => {
    expect(await cancelSubscription(T0)).toBeNull();
    expect(await resumeSubscription(T0)).toBeNull();
  });

  it('carries a renewed period forward when cancelling', async () => {
    storage.local.data.set('subscription', monthly);
    expect(await cancelSubscription(T0 + 40 * DAY)).toMatchObject({ renewsAt: T0 + 60 * DAY, cancelledAt: T0 + 40 * DAY });
  });
});

describe('onSubscriptionChanged', () => {
  it('fires on subscription writes only, until unsubscribed', async () => {
    const callback = vi.fn();
    const stop = onSubscriptionChanged(callback);
    await startTestSubscription('monthly', T0);
    await storage.local.set({ other: 1 });
    await storage.sync.set({ subscription: 1 });
    expect(callback).toHaveBeenCalledTimes(1);
    stop();
    await endTestSubscription();
    expect(callback).toHaveBeenCalledTimes(1);
  });
});
