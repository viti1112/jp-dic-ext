import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extensionIdOf, launchWithExtension } from './profile.ts';

/** Seeds the dictionary once into a profile the tests then copy (see profile.ts). */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const profileDir = await mkdtemp(join(tmpdir(), 'kanjiflow-e2e-seeded-'));
  process.env.KANJIFLOW_SEEDED_PROFILE = profileDir;
  const context = await launchWithExtension(profileDir);
  try {
    const extensionId = await extensionIdOf(context);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.locator('#dict-count').filter({ hasText: /^[\d,]+ entries$/ }).waitFor({ timeout: 180_000 });
  } finally {
    await context.close();
  }
  return async () => {
    await rm(profileDir, { recursive: true, force: true });
  };
}
