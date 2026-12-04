import { test as base, type BrowserContext } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionIdOf, launchWithExtension, seededProfileDir } from './profile.ts';

const DEMO_PAGE_PATH = fileURLToPath(new URL('../demo/page.html', import.meta.url));

export const test = base.extend<{ freshProfile: boolean; context: BrowserContext; extensionId: string; demoUrl: string }>({
  // Most tests start from a copy of the profile global-setup.ts seeded once;
  // `test.use({ freshProfile: true })` starts from nothing instead, to cover
  // a real first install (the dictionary seeding itself).
  freshProfile: [false, { option: true }],
  context: async ({ freshProfile }, use) => {
    // An explicit, unique temp directory per test - not '' (empty string).
    // With '', a test that added a mini-SRS card was once observed seeing an
    // unrelated, older card surface first on the review page instead of its
    // own - stale IndexedDB state bleeding in from an earlier run somehow,
    // even though the launched profile directory's own name was unique each
    // time. Explicitly managing the directory ourselves (and removing it
    // afterward) reproducibly fixed it; use this instead of relying on
    // launchPersistentContext('')'s own temp-profile behavior.
    const userDataDir = await mkdtemp(join(tmpdir(), 'kanjiflow-e2e-'));
    if (!freshProfile) await cp(seededProfileDir(), userDataDir, { recursive: true });
    const context = await launchWithExtension(userDataDir);
    await use(context);
    await context.close();
    await rm(userDataDir, { recursive: true, force: true });
  },
  extensionId: async ({ context }, use) => {
    await use(await extensionIdOf(context));
  },
  // The content script also matches file:// pages, but only once the user
  // allows file access for the extension - a real page served over HTTP, same as demo/record.mjs uses for the README
  // GIF, is what lets these tests exercise the actual Shift+hover pipeline.
  demoUrl: async ({}, use) => {
    const html = await readFile(DEMO_PAGE_PATH);
    const server: Server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    await use(`http://127.0.0.1:${port}/`);
    // The browser can still hold a keep-alive connection open here (the
    // context fixture closes after this one), and server.close() waits for
    // every open connection - on Windows that hung teardown past the test
    // timeout. Drop them first so close() resolves right away.
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  },
});

export const expect = test.expect;
