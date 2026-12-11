import {
  cancelSubscription,
  endTestSubscription,
  getSubscriptionStatus,
  PRO_PRICES,
  resumeSubscription,
  startTestSubscription,
  YEARLY_SAVING_PERCENT,
  type Billing,
  type SubscriptionStatus,
} from '@/utils/subscription.ts';
import { contentRoot, escapeHtml, loadErrorHtml } from './view-utils.ts';

interface Feature {
  text: string;
  soon?: boolean;
}

const FREE_FEATURES: Feature[] = [
  { text: 'Hover dictionary with conjugation lookup' },
  { text: 'Kanji on’yomi & kun’yomi readings' },
  { text: 'Tatoeba example sentences' },
  { text: 'Spaced-repetition review and your own groups' },
  { text: 'JLPT N5 course, 10 new words at a time' },
];

const PRO_FEATURES: Feature[] = [
  { text: 'Everything in Free' },
  { text: 'JLPT N4 – N1 courses: 7,000+ words in study order' },
  { text: 'Add up to 50 new words at a time' },
  { text: 'AI example sentences without your own API key', soon: true },
  { text: 'Cloud sync across browsers', soon: true },
  { text: 'Pitch accent and natural audio', soon: true },
];

export function formatPrice(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatDate(time: number): string {
  return new Date(time).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

function featureListHtml(features: Feature[]): string {
  return `<ul class="plan-features">${features
    .map(
      (feature) =>
        `<li${feature.soon ? ' class="is-soon"' : ''}><span class="plan-check" aria-hidden="true">✓</span>${escapeHtml(feature.text)}${
          feature.soon ? ' <span class="soon-tag">Soon</span>' : ''
        }</li>`,
    )
    .join('')}</ul>`;
}

function billingToggleHtml(billing: Billing): string {
  const option = (value: Billing, label: string, extra = '') =>
    `<button type="button" role="radio" class="billing-option" data-billing="${value}" aria-checked="${billing === value}">${label}${extra}</button>`;
  return `
    <div class="billing-toggle" role="radiogroup" aria-label="Billing period">
      ${option('monthly', 'Monthly')}
      ${option('yearly', 'Yearly', ` <span class="save-tag">−${YEARLY_SAVING_PERCENT}%</span>`)}
    </div>`;
}

function proPriceHtml(billing: Billing): string {
  const price = PRO_PRICES[billing];
  const per = billing === 'monthly' ? 'month' : 'year';
  const note = billing === 'yearly' ? `${formatPrice(price.perMonth)}/month, billed yearly` : 'Cancel any time';
  return `
    <div class="plan-price"><span class="plan-amount">${formatPrice(price.amount)}</span><span class="plan-per">/ ${per}</span></div>
    <div class="plan-note">${note}</div>`;
}

function proActionHtml(status: SubscriptionStatus): string {
  if (status.plan === 'free') return `<button type="button" class="pro-cta" data-action="checkout">Start Pro</button>`;
  return `<div class="plan-current">✓ Your plan</div>`;
}

function manageHtml(status: SubscriptionStatus): string {
  if (status.plan === 'free') return '';
  const line = status.cancelling
    ? `Pro ends on <strong>${formatDate(status.renewsAt)}</strong>. You won’t be charged again.`
    : `${status.billing === 'monthly' ? 'Monthly' : 'Yearly'} plan · renews on <strong>${formatDate(status.renewsAt)}</strong> for ${formatPrice(PRO_PRICES[status.billing].amount)}.`;
  const other: Billing = status.billing === 'monthly' ? 'yearly' : 'monthly';
  return `
    <section class="manage-panel" aria-labelledby="manage-title">
      <h2 id="manage-title">Your subscription</h2>
      <p class="manage-line">${line}</p>
      <div class="manage-actions">
        ${
          status.cancelling
            ? `<button type="button" class="reveal-btn" data-action="resume">Keep Pro</button>`
            : `<button type="button" class="secondary-btn" data-action="switch" data-billing="${other}">Switch to ${other}</button>
               <button type="button" class="secondary-btn" data-action="cancel">Cancel subscription</button>`
        }
        <button type="button" class="delete-btn" data-action="end-test">End test now</button>
      </div>
    </section>`;
}

function checkoutHtml(billing: Billing, now: number): string {
  const price = PRO_PRICES[billing];
  const renews = now + price.periodDays * 24 * 60 * 60 * 1000;
  return `
    <dialog class="checkout" aria-labelledby="checkout-title">
      <form method="dialog" class="checkout-body">
        <div class="checkout-eyebrow">Test checkout</div>
        <h2 id="checkout-title">KanjiFlow Pro · ${billing === 'monthly' ? 'Monthly' : 'Yearly'}</h2>
        <dl class="checkout-lines">
          <div><dt>Due today</dt><dd>${formatPrice(price.amount)}</dd></div>
          <div><dt>Then</dt><dd>${formatPrice(price.amount)} every ${billing === 'monthly' ? 'month' : 'year'} from ${formatDate(renews)}</dd></div>
        </dl>
        <p class="checkout-notice">This is a test. No payment is taken and no card is needed — confirming only switches Pro on in this browser.</p>
        <div class="checkout-actions">
          <button type="submit" class="secondary-btn" value="cancel">Back</button>
          <button type="button" class="pro-cta" data-action="confirm">Confirm test subscription</button>
        </div>
      </form>
    </dialog>`;
}

function openDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

/** "Pro": plans, a test checkout, and managing the (test) subscription. */
export async function showPro(isCurrent: () => boolean, onPlanChanged: () => void): Promise<void> {
  let status: SubscriptionStatus;
  try {
    status = await getSubscriptionStatus();
  } catch (error) {
    console.error('Loading the subscription failed:', error);
    if (isCurrent()) contentRoot().innerHTML = loadErrorHtml('your plan');
    return;
  }
  if (!isCurrent()) return;
  let billing: Billing = status.plan === 'pro' ? status.billing : 'yearly';
  let welcome = false;

  function render(): void {
    const content = contentRoot();
    const isPro = status.plan === 'pro';
    content.innerHTML = `
      <div class="pro-page">
        <div class="test-ribbon" role="note">Test mode — nothing here is charged</div>
        ${welcome ? `<div class="welcome-banner" role="status"><strong>Welcome to Pro!</strong> Every JLPT course is unlocked. <a href="#courses">Open courses →</a></div>` : ''}
        <header class="pro-hero">
          <div class="pro-eyebrow"><span lang="ja">上達</span> KanjiFlow Pro</div>
          <h1>Go from N5 to N1 with courses built into your reading.</h1>
          <p>Every JLPT word list in study order, fed into your spaced-repetition review a batch at a time.</p>
        </header>
        ${isPro ? '' : billingToggleHtml(billing)}
        <div class="plans">
          <article class="plan plan-free" aria-labelledby="plan-free-title">
            <h2 id="plan-free-title" class="plan-name">Free</h2>
            <div class="plan-price"><span class="plan-amount">$0</span><span class="plan-per">/ forever</span></div>
            <div class="plan-note">The full dictionary, always free</div>
            ${isPro ? '' : `<div class="plan-current">✓ Your plan</div>`}
            ${featureListHtml(FREE_FEATURES)}
          </article>
          <article class="plan plan-pro" aria-labelledby="plan-pro-title">
            <div class="plan-badge">Most popular</div>
            <h2 id="plan-pro-title" class="plan-name">Pro</h2>
            ${proPriceHtml(status.plan === 'pro' ? status.billing : billing)}
            ${proActionHtml(status)}
            ${featureListHtml(PRO_FEATURES)}
          </article>
        </div>
        ${manageHtml(status)}
        <p class="pro-footnote">JLPT lists: Jonathan Waller (tanos.co.uk, CC BY), matched to JMdict by stephenmk/yomitan-jlpt-vocab (CC BY-SA 4.0). Official JLPT word lists don’t exist; these are the widely used community lists.</p>
        ${checkoutHtml(billing, Date.now())}
      </div>`;
    bind(content);
  }

  function bind(content: HTMLElement): void {
    for (const option of content.querySelectorAll<HTMLButtonElement>('.billing-option')) {
      option.addEventListener('click', () => {
        billing = option.dataset.billing as Billing;
        render();
      });
    }
    const dialog = content.querySelector<HTMLDialogElement>('.checkout')!;
    content.querySelector('[data-action="checkout"]')?.addEventListener('click', () => openDialog(dialog));
    dialog.querySelector('[data-action="confirm"]')!.addEventListener('click', () => {
      closeDialog(dialog);
      void change(() => startTestSubscription(billing), true);
    });
    content.querySelector('[data-action="cancel"]')?.addEventListener('click', () => void change(() => cancelSubscription()));
    content.querySelector('[data-action="resume"]')?.addEventListener('click', () => void change(() => resumeSubscription()));
    content.querySelector('[data-action="end-test"]')?.addEventListener('click', () => void change(() => endTestSubscription()));
    const switchButton = content.querySelector<HTMLButtonElement>('[data-action="switch"]');
    switchButton?.addEventListener('click', () => void change(() => startTestSubscription(switchButton.dataset.billing as Billing)));
  }

  async function change(action: () => Promise<unknown>, isCheckout = false): Promise<void> {
    try {
      await action();
      status = await getSubscriptionStatus();
    } catch (error) {
      console.error('Changing the subscription failed:', error);
      if (!isCurrent()) return;
      render();
      const banner = document.createElement('div');
      banner.className = 'empty-state';
      banner.setAttribute('role', 'alert');
      banner.textContent = 'Couldn’t update your plan — please try again.';
      contentRoot().prepend(banner);
      return;
    }
    if (!isCurrent()) return;
    if (status.plan === 'pro') billing = status.billing;
    welcome = isCheckout && status.plan === 'pro';
    onPlanChanged();
    render();
  }

  render();
}
