import { chromium, type BrowserContext } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/**
 * The end-to-end build (`npm run build:e2e`, i.e. `wxt build --mode e2e`):
 * the same extension as a release build, except that the lookup popup's
 * shadow root is open so Playwright can look inside it (see .env.e2e).
 */
export const EXTENSION_PATH = fileURLToPath(new URL('../.output/chrome-mv3-e2e', import.meta.url));

/**
 * A browser profile with the dictionary already seeded, made once per run by
 * global-setup.ts and copied for each test - seeding ~219k entries takes
 * most of a minute, and paying it in every test made the suite crawl. The
 * extension's ID comes from its path, so it is the same in every copy.
 */
export function seededProfileDir(): string {
  // Set by global-setup.ts; Playwright passes it on to every worker process.
  const dir = process.env.KANJIFLOW_SEEDED_PROFILE;
  if (!dir) throw new Error('No seeded profile - run the tests through playwright.config.ts (globalSetup).');
  return dir;
}

export function launchWithExtension(userDataDir: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(userDataDir, {
    headless: false, // MV3 extensions don't reliably load in headless Chromium
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`, '--headless=new'],
  });
}

export async function extensionIdOf(context: BrowserContext): Promise<string> {
  // The background service worker's URL is chrome-extension://<id>/background.js -
  // waiting for it is also how we know the extension finished registering.
  let [background] = context.serviceWorkers();
  if (!background) background = await context.waitForEvent('serviceworker');
  return new URL(background.url()).hostname;
}
