import { browser } from 'wxt/browser';

/**
 * KanjiFlow Pro - TEST MODE ONLY. There is no payment provider and no
 * server yet: "subscribing" just records a plan in chrome.storage.local so
 * the Pro screens and Pro-only features can be tried end to end. No card
 * details are ever asked for or stored. A real launch replaces
 * startTestSubscription() with a checkout (e.g. Lemon Squeezy / Stripe)
 * whose licence the background verifies against a server.
 */
const STORAGE_KEY = 'subscription';
const DAY_MS = 24 * 60 * 60 * 1000;

export type Billing = 'monthly' | 'yearly';

export interface PlanPrice {
  /** Price per billing period, in US dollars. */
  amount: number;
  periodDays: number;
  /** What the price works out to per month, for comparing the two. */
  perMonth: number;
}

export const PRO_PRICES: Record<Billing, PlanPrice> = {
  monthly: { amount: 4.99, periodDays: 30, perMonth: 4.99 },
  yearly: { amount: 39.99, periodDays: 365, perMonth: 3.33 },
};

/** How much cheaper a year is than twelve months, in whole percent. */
export const YEARLY_SAVING_PERCENT = Math.round((1 - PRO_PRICES.yearly.amount / (PRO_PRICES.monthly.amount * 12)) * 100);

export interface Subscription {
  plan: 'pro';
  billing: Billing;
  startedAt: number;
  /** End of the current paid period: the next renewal, or when access ends once cancelled. */
  renewsAt: number;
  /** Set when the user cancels: Pro stays on until `renewsAt`, then ends. */
  cancelledAt: number | null;
  /** Always true until real payments exist - shown in the UI so nobody thinks they were charged. */
  testMode: true;
}

export type SubscriptionStatus =
  | { plan: 'free' }
  | { plan: 'pro'; billing: Billing; renewsAt: number; cancelling: boolean; testMode: true };

function isBilling(value: unknown): value is Billing {
  return value === 'monthly' || value === 'yearly';
}

/** Validates what's in storage; anything malformed counts as no subscription. */
export function parseSubscription(raw: unknown): Subscription | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Record<string, unknown>;
  const isTime = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value > 0;
  if (s.plan !== 'pro' || !isBilling(s.billing) || !isTime(s.startedAt) || !isTime(s.renewsAt)) return null;
  if (s.cancelledAt !== null && !isTime(s.cancelledAt)) return null;
  return {
    plan: 'pro',
    billing: s.billing,
    startedAt: s.startedAt as number,
    renewsAt: s.renewsAt as number,
    cancelledAt: s.cancelledAt as number | null,
    testMode: true,
  };
}

/**
 * What the subscription means at `now`. An active one whose period has
 * passed renews itself (as a real card charge would); a cancelled one
 * whose period has passed is over.
 */
export function subscriptionStatus(subscription: Subscription | null, now = Date.now()): SubscriptionStatus {
  if (!subscription) return { plan: 'free' };
  const cancelling = subscription.cancelledAt !== null;
  if (cancelling && now >= subscription.renewsAt) return { plan: 'free' };
  return { plan: 'pro', billing: subscription.billing, renewsAt: renewedUntil(subscription, now), cancelling, testMode: true };
}

/** The end of the period that contains `now`, stepping the renewal date forward whole periods. */
function renewedUntil(subscription: Subscription, now: number): number {
  if (now < subscription.renewsAt) return subscription.renewsAt;
  const period = PRO_PRICES[subscription.billing].periodDays * DAY_MS;
  const periodsPassed = Math.floor((now - subscription.renewsAt) / period) + 1;
  return subscription.renewsAt + periodsPassed * period;
}

export async function getSubscription(): Promise<Subscription | null> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  return parseSubscription(stored[STORAGE_KEY]);
}

export async function getSubscriptionStatus(now = Date.now()): Promise<SubscriptionStatus> {
  return subscriptionStatus(await getSubscription(), now);
}

export async function isPro(now = Date.now()): Promise<boolean> {
  return (await getSubscriptionStatus(now)).plan === 'pro';
}

/** Test checkout: starts (or switches to) Pro with the chosen billing. Nothing is charged. */
export async function startTestSubscription(billing: Billing, now = Date.now()): Promise<Subscription> {
  const subscription: Subscription = {
    plan: 'pro',
    billing,
    startedAt: now,
    renewsAt: now + PRO_PRICES[billing].periodDays * DAY_MS,
    cancelledAt: null,
    testMode: true,
  };
  await browser.storage.local.set({ [STORAGE_KEY]: subscription });
  return subscription;
}

/** Cancels at the end of the current period - Pro keeps working until then. */
export async function cancelSubscription(now = Date.now()): Promise<Subscription | null> {
  const current = await getSubscription();
  const status = subscriptionStatus(current, now);
  if (!current || status.plan !== 'pro') return null;
  const cancelled: Subscription = { ...current, renewsAt: status.renewsAt, cancelledAt: current.cancelledAt ?? now };
  await browser.storage.local.set({ [STORAGE_KEY]: cancelled });
  return cancelled;
}

/** Undoes a cancellation while the period is still running. */
export async function resumeSubscription(now = Date.now()): Promise<Subscription | null> {
  const current = await getSubscription();
  const status = subscriptionStatus(current, now);
  if (!current || status.plan !== 'pro') return null;
  const resumed: Subscription = { ...current, renewsAt: status.renewsAt, cancelledAt: null };
  await browser.storage.local.set({ [STORAGE_KEY]: resumed });
  return resumed;
}

/** Test mode only: drops the subscription immediately, back to Free. */
export async function endTestSubscription(): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: null });
}

/** Called when the stored subscription changes (e.g. from another tab). */
export function onSubscriptionChanged(callback: () => void): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area === 'local' && STORAGE_KEY in changes) callback();
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
