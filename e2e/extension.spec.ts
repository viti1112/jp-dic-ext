import type { Page } from '@playwright/test';
import { shortGloss } from '../utils/srs/quiz.ts';
import { expect, test } from './fixtures.ts';

test('the popup opens without technical dictionary details', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);

  await expect(page.locator('.brand-name')).toHaveText('KanjiFlow');
  // Which dictionary is loaded, and how big it is, belongs in the settings.
  await expect(page.getByText('JMdict')).toHaveCount(0);
  await expect(page.locator('#dict-count')).toHaveCount(0);
  // Once seeded, the one-time "loading" note goes away.
  await expect(page.locator('#dict-loading')).toBeHidden({ timeout: 60_000 });
});

test.describe('on a first install', () => {
  test.use({ freshProfile: true });

  test('the options page shows a non-zero dictionary count once seeded', async ({ context, extensionId }) => {
    // The one test that seeds all ~219k entries from scratch: about a minute
    // on a fast machine, more on a busy one.
    test.setTimeout(240_000);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);

    // Seeding ~219k entries from scratch on a brand-new profile can take a while.
    await expect(page.locator('#dict-count')).not.toHaveText('…', { timeout: 200_000 });
    await expect(page.locator('#dict-count')).toHaveText(/^[\d,]+ entries$/);
  });
});

test('the options page opens and persists the deck name and Claude API key across a reload', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);

  await expect(page.locator('.brand-name')).toHaveText('KanjiFlow');

  const deckInput = page.locator('#deck-input');
  await deckInput.fill('E2E::Deck');
  await deckInput.dispatchEvent('change');

  const claudeKeyInput = page.locator('#claude-key-input');
  await claudeKeyInput.fill('sk-ant-e2e-test');
  await claudeKeyInput.dispatchEvent('change');
  await expect(page.locator('#claude-key-hint')).toHaveText('Saved.');

  await page.reload();
  await expect(page.locator('#deck-input')).toHaveValue('E2E::Deck');
  await expect(page.locator('#claude-key-input')).toHaveValue('sk-ant-e2e-test');
});

test('the review page opens without crashing when there are no due cards', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/review.html`);

  await expect(page.locator('.brand')).toBeVisible();
});

/** The answer button holding the right meaning of the word on the current quiz card - read from the extension's own word list, not from the page, which doesn't mark it before answering. */
async function correctChoice(review: Page) {
  const headword = (await review.locator('.headword').first().innerText()).trim();
  const cards = (await review.evaluate(() =>
    (globalThis as unknown as { chrome: { runtime: { sendMessage(m: unknown): Promise<{ cards: { headword: string; glosses: string }[] }> } } }).chrome.runtime
      .sendMessage({ type: 'getAllSrsCards' })
      .then((r) => r.cards),
  )) as { headword: string; glosses: string }[];
  const card = cards.find((c) => headword.startsWith(c.headword))!;
  return review.locator('.choice-btn').filter({ has: review.getByText(shortGloss(card.glosses), { exact: true }) });
}

/** Any answer button except the right one. */
async function wrongChoice(review: Page) {
  const right = await (await correctChoice(review)).getAttribute('data-index');
  return review.locator(`.choice-btn:not([data-index="${right}"])`).first();
}

/** Finds the pixel center of the first character at `search` within `selector`'s own (direct) text node, via the Range API - precise rather than guessing coordinates from font metrics. */
async function locateChar(page: Page, selector: string, search: string): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ selector, search }) => {
      const node = document.querySelector(selector)!.firstChild!;
      const start = node.textContent!.indexOf(search);
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + 1);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },
    { selector, search },
  );
}

/**
 * Holds `modifierKey` (or holds nothing, for `activationMode: 'always'` -
 * pass `null`) and nudges the mouse onto `target` repeatedly until the
 * dictionary popup actually shows a headword - the ~219k-entry dictionary's
 * seed time on a cold profile varies with machine load, so a fixed delay
 * would be flaky. Leaves the key held (if any) on success.
 *
 * Each test gets its own fresh browser profile (see fixtures.ts), so this
 * isn't a cache hit off an earlier test's already-seeded dictionary - the
 * full cold-seed cost (same one `requestDictionaryCount` polls up to 60s for
 * elsewhere in this file) applies independently every time, so the retry
 * budget here needs to match that, not just cover a quick UI render.
 *
 * Nudges by 1px *vertically* between attempts (not horizontally): a
 * horizontal nudge risks crossing into the next character's glyph on a
 * `target.x` that was already right at a character boundary, moving
 * `cursorIndex` one character to the right - which `lookupAtCursor`'s
 * forward-only search (see CLAUDE.md) then can't see past, matching a
 * shorter/different real word instead of the one this is supposed to hover.
 * A small vertical nudge still forces a fresh `mousemove` event each retry
 * without risking that.
 */
async function hoverUntilVisible(page: Page, target: { x: number; y: number }, modifierKey: 'Shift' | 'Alt' | null): Promise<void> {
  const headword = page.locator('.headword').first();
  for (let attempt = 0; attempt < 60; attempt++) {
    if (modifierKey) await page.keyboard.down(modifierKey);
    await page.mouse.move(target.x, target.y + (attempt % 2), { steps: 5 });
    await page.waitForTimeout(1000);
    if (await headword.isVisible().catch(() => false)) return;
    if (modifierKey) await page.keyboard.up(modifierKey);
  }
  throw new Error('Dictionary popup never appeared - is the dictionary still seeding?');
}

test('Shift+hover over conjugated text shows the deinflected dictionary entry', async ({ context, demoUrl }) => {
  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50); // start away from the text
  await hoverUntilVisible(page, target, 'Shift');
  await page.keyboard.up('Shift');

  await expect(page.locator('.headword').first()).toHaveText('読む');
  await expect(page.locator('.reading').first()).toHaveText('よむ');
  // KANJIDIC2 readings for the headword's kanji, with the one 読む uses highlighted.
  await expect(page.locator('.kanji-char').first()).toHaveText('読');
  await expect(page.locator('.kanji-reading.used').first()).toHaveText('よむ');
  await expect(page.locator('.kanji').first()).toContainText('ドク');
});

test('pinning a match, adding it to the mini-SRS queue, and reviewing it works end to end', async ({ context, extensionId, demoUrl }) => {
  // Switch to the mini-SRS backend via the real options UI - AnkiConnect
  // isn't running in this environment, and the add-card button's behavior
  // depends on this setting, same as a real user toggling it.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#backend-segmented button[data-backend="srs"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');

  // Click to pin (still holding Shift, as the content script requires).
  await page.mouse.click(target.x, target.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('.headword').first()).toHaveText('読む'); // pinning must not change which entry is showing

  // Tatoeba's sentences show without a click, offline - no API key is set here.
  await expect(page.locator('.example-line mark').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.example-source').first()).toContainText('Tatoeba');

  const addButton = page.locator('.add-btn').first();
  await expect(addButton).toBeVisible();
  await addButton.click();
  await expect(addButton).toHaveText('✓ Added', { timeout: 10_000 });
  await page.close();

  const review = await context.newPage();
  await review.goto(`chrome-extension://${extensionId}/review.html`);
  await expect(review.locator('.headword')).toContainText('読む');

  // Multiple choice: the right meaning among wrong ones (random dictionary
  // words here, since the list has just this one word).
  await expect(review.locator('.choice-btn')).toHaveCount(4);
  await (await correctChoice(review)).click();
  await expect(review.locator('.choice-btn.correct')).toHaveCount(1);
  await expect(review.locator('.quiz-reading')).toHaveText('よむ');
  await review.click('#next');
  // A freshly-reviewed card's dueAt moves into the future, so the queue
  // empties rather than looping back to the same card.
  await expect(review.locator('.empty-state')).toBeVisible({ timeout: 10_000 });
});

test('the word list keeps reviewed words, repeats them as often as wanted, and deletes on request', async ({ context, extensionId, demoUrl }) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#backend-segmented button[data-backend="srs"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);
  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');
  await page.keyboard.up('Shift');
  const addButton = page.locator('.add-btn').first();
  const box = (await addButton.boundingBox())!;
  await page.mouse.move(target.x, target.y + 30, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(addButton).toHaveText('✓ Added', { timeout: 10_000 });
  await page.close();

  const review = await context.newPage();
  await review.goto(`chrome-extension://${extensionId}/review.html`);

  // Scheduled review: a wrong answer shows the right one and keeps the
  // word in this session...
  await (await wrongChoice(review)).click();
  await expect(review.locator('.choice-btn.wrong')).toHaveCount(1);
  await expect(review.locator('.choice-btn.correct')).toHaveCount(1);
  await review.click('#next');
  await expect(review.locator('.headword')).toContainText('読む');
  // ...and once answered right (keyboard: its number, then Enter) it leaves today's queue.
  const right = Number(await (await correctChoice(review)).getAttribute('data-index'));
  await review.keyboard.press(String(right + 1));
  await expect(review.locator('.choice-btn.correct')).toHaveCount(1);
  await review.keyboard.press('Enter');
  await expect(review.locator('.empty-state')).toBeVisible();

  // It is still in "My words", and can be practised round after round.
  await review.click('.tabs a[data-route="words"]');
  await expect(review.locator('.word-row')).toHaveCount(1);
  await expect(review.locator('.word-headword')).toHaveText('読む');

  // Its own page: grammar in plain words and the conjugated forms.
  await review.click('.word-link');
  await expect(review.locator('.grammar-list dd').first()).toHaveText('Verb');
  await expect(review.locator('.word-detail .kanji-char').first()).toHaveText('読');
  await expect(review.locator('.word-detail .kanji-reading.used').first()).toHaveText('よむ');
  await expect(review.locator('.grammar-list')).toContainText('Group 1 (godan)');
  await expect(review.locator('.forms-table')).toContainText('読みます');
  await expect(review.locator('.forms-table')).toContainText('読まない');
  await expect(review.locator('.tatoeba-example').first()).toBeVisible();
  await expect(review.locator('.tatoeba-example mark').first()).toBeVisible();
  await review.click('[data-action="back"]');
  await expect(review.locator('.word-row')).toHaveCount(1);

  await review.click('.list-header .reveal-btn');
  for (let round = 0; round < 2; round++) {
    await (await correctChoice(review)).click();
    await review.click('#next');
    await expect(review.locator('#again-round')).toBeVisible();
    if (round === 0) await review.click('#again-round');
  }

  // Deleting asks once more, then removes the word.
  await review.click('.tabs a[data-route="words"]');
  const deleteButton = review.locator('.word-row .delete-btn');
  await deleteButton.click();
  await expect(deleteButton).toHaveText('Delete?');
  await deleteButton.click();
  await expect(review.locator('.word-row')).toHaveCount(0);
  await review.reload();
  await expect(review.locator('.word-row')).toHaveCount(0);
});

test('the "+ Anki" button fails gracefully (not a hang or a crash) when AnkiConnect is unreachable', async ({ context, extensionId, demoUrl }) => {
  // Switch to Anki mode via the real options UI - the default is the
  // mini-SRS (see utils/settings.ts), so this has to be explicit. Nothing
  // in this environment runs AnkiConnect, which is exactly the case this
  // test is for: does the extension fail this *visibly and recoverably*,
  // rather than hanging forever or throwing, when Anki genuinely isn't there.
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#backend-segmented button[data-backend="anki"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');

  await page.mouse.click(target.x, target.y);
  await page.keyboard.up('Shift');

  const addButton = page.locator('.add-btn').first();
  await expect(addButton).toHaveText('+ Anki'); // confirms the backend switch actually took effect
  await addButton.click();

  // utils/anki.ts's fetchWithTimeout caps this at 10s - well under this
  // assertion's own timeout, so a real hang (the bug a bare fetch() with no
  // timeout would risk) would fail this test rather than just being slow.
  await expect(addButton).toHaveText('✗ Error', { timeout: 15_000 });
  expect(await addButton.isDisabled()).toBe(false); // retryable, e.g. once Anki is actually started
  expect(await addButton.getAttribute('title')).toContain('AnkiConnect');

  // Retrying doesn't hang or throw either - same outcome, not stuck on "...".
  await addButton.click();
  await expect(addButton).toHaveText('✗ Error', { timeout: 15_000 });
});

test('hovering the right half of a one-kanji link still looks that kanji up', async ({ context, demoUrl }) => {
  const page = await context.newPage();
  await page.goto(demoUrl);

  // Over the right half of a glyph, caretRangeFromPoint puts the caret
  // *after* it - for the only character of a link, that's the very end of
  // its text node. This used to leave nothing to look up, so the popup
  // never showed there.
  const center = await locateChar(page, '#link', '猫');
  const width = await page.evaluate(() => document.querySelector('#link')!.getBoundingClientRect().width);
  const target = { x: center.x + width * 0.3, y: center.y };
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');
  await page.keyboard.up('Shift');

  await expect(page.locator('.headword').first()).toHaveText('猫');
});

test('moving the cursor down from the word into the popup keeps it open, so a card can be added without pinning', async ({ context, extensionId, demoUrl }) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#backend-segmented button[data-backend="srs"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');
  await page.keyboard.up('Shift'); // the user lets go of the key on the way down

  const addButton = page.locator('.add-btn').first();
  const popupBox = (await page.locator('.popup').boundingBox())!;
  const buttonBox = (await addButton.boundingBox())!;
  // Straight down into the popup, then across to the button - over the
  // gap under the word and over page text covered by the popup.
  await page.mouse.move(target.x, popupBox.y + 10, { steps: 10 });
  await page.mouse.move(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2, { steps: 10 });
  await expect(page.locator('.headword').first()).toHaveText('読む');

  await page.mouse.click(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2);
  await expect(addButton).toHaveText('✓ Added', { timeout: 10_000 });

  // Leaving the popup without the modifier closes it as before.
  await page.mouse.move(5, 5, { steps: 5 });
  await expect(page.locator('.headword').first()).toBeHidden();
});

test('click-to-pin does not hijack a real link click', async ({ context, demoUrl }) => {
  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#link', '猫');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift'); // 猫 ("cat") is a real dictionary word, so a popup is expected here too

  // Holding Shift while clicking a link is itself a native browser gesture
  // (open in a new window) - unrelated to this extension, but it means a
  // successful native click here opens a *second* page rather than
  // navigating the current one, so that's what proves preventDefault()
  // wasn't called.
  const newPagePromise = context.waitForEvent('page');
  await page.mouse.click(target.x, target.y);

  // isInteractiveElement() must have made the content script back off and
  // let the native <a> click through, instead of preventDefault()-ing it to
  // pin the popup - the normal page behavior (opening the link) takes
  // priority over the lookup feature for an actual link.
  const newPage = await newPagePromise;
  await expect(newPage).toHaveURL(/#visited$/);
  await newPage.close();

  // If the click had pinned the popup on the original page instead,
  // show()/hide() would both be no-ops until Escape - releasing Shift
  // (checked before anything else in the mousemove handler) and moving off
  // the word should hide it normally, proving it never pinned. (Moving off
  // it, not just nudging: over the word itself, or on the way into the
  // popup, an unpinned popup deliberately stays open - see isInHoverZone.)
  await page.keyboard.up('Shift');
  // The far corner, not just above the word: with its example sentences the
  // popup can be tall enough to be clamped over the word in a short window.
  await page.mouse.move(5, 5, { steps: 2 });
  await expect(page.locator('.headword').first()).toBeHidden();
});

test('clicking anywhere outside the pinned popup closes it, the same as Escape', async ({ context, demoUrl }) => {
  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');

  // Click to pin (still holding Shift, as the content script requires).
  await page.mouse.click(target.x, target.y);
  await page.keyboard.up('Shift');
  await expect(page.locator('.headword').first()).toBeVisible();

  // A plain click elsewhere on the page - not Shift-held, not on the
  // popup, not on an interactive element (that's the separate link-click
  // test above) - should dismiss the pinned popup just like Escape does,
  // rather than leaving it stuck open until the user finds the right key.
  const elsewhere = page.locator('#elsewhere');
  await elsewhere.click();
  await expect(page.locator('.headword').first()).toBeHidden();

  // Hovering the very same character again shows it again - closing must
  // not leave that lookup remembered as "already done".
  await page.keyboard.down('Shift');
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await expect(page.locator('.headword').first()).toBeVisible({ timeout: 5_000 });
  await page.keyboard.up('Shift');
});

test('Alt+hover activates the lookup when activationMode is set to "alt", and Shift no longer does', async ({
  context,
  extensionId,
  demoUrl,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#activation-segmented button[data-mode="alt"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Alt');
  await page.keyboard.up('Alt');
  await expect(page.locator('.headword').first()).toHaveText('読む');

  // Move away, then back with Shift instead - isActivationHeld() must reject
  // it now that the configured mode is 'alt', confirming the setting itself
  // (not some unrelated always-on behavior) is what made the hover above work.
  await page.mouse.move(target.x, target.y - 50);
  await page.waitForTimeout(300);
  await page.keyboard.down('Shift');
  await page.mouse.move(target.x, target.y, { steps: 5 });
  await page.waitForTimeout(500);
  await expect(page.locator('.headword').first()).toBeHidden();
  await page.keyboard.up('Shift');
});

test('hovering with no modifier key activates the lookup when activationMode is set to "always"', async ({
  context,
  extensionId,
  demoUrl,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#activation-segmented button[data-mode="always"]');
  await options.waitForTimeout(300);
  await options.close();

  const page = await context.newPage();
  await page.goto(demoUrl);

  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, null); // no key held at all

  await expect(page.locator('.headword').first()).toHaveText('読む');
});

test('word groups: create a named group, add a word into it from the popup, remove it from the group, and delete it entirely', async ({
  context,
  extensionId,
  demoUrl,
}) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.click('#backend-segmented button[data-backend="srs"]');
  await options.waitForTimeout(300);
  await options.close();

  // Create a group with a name of the user's own; a second one with the same name is refused.
  const review = await context.newPage();
  await review.goto(`chrome-extension://${extensionId}/review.html#groups`);
  await review.fill('.group-name-input', 'Verbs');
  await review.click('.group-form button[type="submit"]');
  await expect(review.locator('.group-row')).toHaveCount(1);
  await expect(review.locator('.group-row .word-headword')).toHaveText('Verbs');
  await review.fill('.group-name-input', 'verbs');
  await review.click('.group-form button[type="submit"]');
  await expect(review.locator('.form-error')).toHaveText('You already have a group with that name.');
  await expect(review.locator('.group-row')).toHaveCount(1);

  // Add a word straight into the group from the lookup popup.
  const page = await context.newPage();
  await page.goto(demoUrl);
  const target = await locateChar(page, '#text', '読みました');
  await page.mouse.move(target.x, target.y - 50);
  await hoverUntilVisible(page, target, 'Shift');
  await page.keyboard.up('Shift');
  const addButton = page.locator('.add-btn').first();
  const box = (await addButton.boundingBox())!;
  await page.mouse.move(target.x, target.y + 30, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 10 });
  await page.locator('.group-select').first().selectOption({ label: 'Verbs' });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(addButton).toHaveText('✓ Added', { timeout: 10_000 });
  await page.close();

  // Open the group: the word is in it; removing it from the group keeps it in My words.
  await review.reload(); // the same URL again would only be a same-page hash jump, keeping the stale count
  await review.bringToFront();
  await expect(review.locator('.group-count')).toHaveText('1 word');
  await review.click('.group-link');
  await expect(review.locator('.group-title')).toHaveText('Verbs');
  await expect(review.locator('.word-row')).toHaveCount(1);
  await expect(review.locator('.word-headword')).toHaveText('読む');
  await review.click('[data-action="remove"]');
  await expect(review.locator('.word-row')).toHaveCount(0);
  await review.click('.tabs a[data-route="words"]');
  await expect(review.locator('.word-row')).toHaveCount(1);
  await expect(review.locator('.group-chip')).toHaveCount(0);

  // Put it back from My words, then delete it entirely from inside the group.
  await review.locator('.add-to-group').selectOption({ label: 'Verbs' });
  await expect(review.locator('.group-chip')).toHaveText('Verbs');
  await review.click('.group-chip');
  await expect(review.locator('.word-row')).toHaveCount(1);
  await review.click('.word-row [data-action="delete"]');
  await expect(review.locator('.word-row [data-action="delete"]')).toHaveText('Delete everywhere?');
  await review.click('.word-row [data-action="delete"]');
  await expect(review.locator('.word-row')).toHaveCount(0);
  await review.click('.tabs a[data-route="words"]');
  await expect(review.locator('.empty-state')).toContainText('Your list is empty');

  // Deleting the group takes two clicks.
  await review.click('.tabs a[data-route="groups"]');
  await review.click('[data-action="delete-group"]');
  await review.click('[data-action="delete-group"]');
  await expect(review.locator('.group-row')).toHaveCount(0);
});

test('words and groups can be backed up to a file and restored from it', async ({ context, extensionId }) => {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.evaluate(async () => {
    const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage(m: unknown): Promise<unknown> } } }).chrome.runtime;
    await runtime.sendMessage({ type: 'srsGroups', op: 'create', name: 'Verbs' });
    const card = { entryId: 1, headword: '読む', reading: 'よむ', glosses: 'to read' };
    await runtime.sendMessage({ type: 'addToSrs', card, groupId: 1 });
  });

  const downloading = options.waitForEvent('download');
  await options.click('#export-words');
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^kanjiflow-words-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(options.locator('#backup-hint')).toHaveText('Backed up 1 word.');
  const backupPath = await download.path();

  // Lose everything, then restore it from the file.
  const review = await context.newPage();
  await review.goto(`chrome-extension://${extensionId}/review.html#words`);
  await review.click('[data-action="delete"]');
  await review.click('[data-action="delete"]');
  await expect(review.locator('.word-row')).toHaveCount(0);
  await review.goto(`chrome-extension://${extensionId}/review.html#groups`);
  await review.click('[data-action="delete-group"]');
  await review.click('[data-action="delete-group"]');
  await expect(review.locator('.group-row')).toHaveCount(0);

  await options.setInputFiles('#import-words', backupPath);
  await expect(options.locator('#backup-hint')).toHaveText('Restored: 1 new word, 1 new group.');
  await review.reload();
  await expect(review.locator('.group-row .word-headword')).toHaveText('Verbs');
  await expect(review.locator('.group-count')).toHaveText('1 word');
});

test('a JLPT course fills the review, and the test Pro checkout unlocks the other levels', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/review.html#courses`);
  const n5 = page.locator('.course-card[data-level="n5"]');
  await expect(page.locator('.course-card[data-level="n4"]')).toHaveClass(/is-locked/);
  await n5.locator('[data-action="add"]').click();
  await expect(n5.locator('.course-status')).toHaveText('10 words added — they’re waiting in Review.', { timeout: 15_000 });
  await expect(page.locator('#words-count')).toHaveText('10');

  await page.click('#plan-pill');
  await page.click('[data-action="checkout"]');
  await expect(page.locator('.checkout')).toBeVisible();
  await page.click('[data-action="confirm"]');
  await expect(page.locator('.welcome-banner')).toBeVisible();
  await expect(page.locator('#plan-pill')).toHaveText('Pro');

  await page.click('.welcome-banner a');
  await expect(page.locator('.course-card[data-level="n4"]')).not.toHaveClass(/is-locked/);
  await expect(page.locator('.course-card[data-level="n1"] [data-batch]')).toBeVisible();
});
