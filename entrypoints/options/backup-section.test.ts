// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_SECTION_HTML, describeImport, initBackupSection } from './backup-section.ts';

const messaging = vi.hoisted(() => ({
  requestExportSrsData: vi.fn(),
  requestImportSrsData: vi.fn(),
}));
vi.mock('@/utils/messaging.ts', () => messaging);

const hint = () => document.querySelector('#backup-hint')!.textContent;

function pickFile(text: string, size?: number) {
  const input = document.querySelector<HTMLInputElement>('#import-words')!;
  const file = new File([text], 'backup.json', { type: 'application/json' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = BACKUP_SECTION_HTML;
  initBackupSection();
});

describe('describeImport', () => {
  it('sums up what a restore added', () => {
    expect(describeImport({ ok: true, addedWords: 1, updatedWords: 0, addedGroups: 0 })).toBe('Restored: 1 new word.');
    expect(describeImport({ ok: true, addedWords: 3, updatedWords: 2, addedGroups: 1 })).toBe('Restored: 3 new words, 2 added to more groups, 1 new group.');
  });

  it('explains each failure in plain words', () => {
    expect(describeImport({ ok: false, reason: 'not-a-backup' })).toBe('That file isn’t a KanjiFlow backup.');
    expect(describeImport({ ok: false, reason: 'invalid' })).toContain('damaged');
  });
});

describe('backup section', () => {
  it('"Back up words" downloads a dated JSON file and says how many words it holds', async () => {
    messaging.requestExportSrsData.mockResolvedValue({ app: 'KanjiFlow', format: 1, exportedAt: 0, cards: [{}, {}], groups: [] });
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/^kanjiflow-words-\d{4}-\d{2}-\d{2}\.json$/);
    });

    document.querySelector<HTMLButtonElement>('#export-words')!.click();
    await vi.waitFor(() => expect(hint()).toBe('Backed up 2 words.'));
    expect(click).toHaveBeenCalled();
  });

  it('tells the user when the backup couldn’t be made', async () => {
    messaging.requestExportSrsData.mockResolvedValue(null);
    document.querySelector<HTMLButtonElement>('#export-words')!.click();
    await vi.waitFor(() => expect(hint()).toContain('Couldn’t create the backup'));
  });

  it('"Restore from backup" sends the parsed file and reports the result', async () => {
    messaging.requestImportSrsData.mockResolvedValue({ ok: true, addedWords: 2, updatedWords: 0, addedGroups: 1 });
    pickFile('{"app":"KanjiFlow"}');
    await vi.waitFor(() => expect(hint()).toBe('Restored: 2 new words, 1 new group.'));
    expect(messaging.requestImportSrsData).toHaveBeenCalledWith({ app: 'KanjiFlow' });
  });

  it('refuses a file that isn’t JSON, or is far too big, without sending it', async () => {
    pickFile('not json');
    await vi.waitFor(() => expect(hint()).toBe('That file isn’t a KanjiFlow backup.'));
    pickFile('{}', 60 * 1024 * 1024);
    await vi.waitFor(() => expect(hint()).toBe('That backup is too large to import.'));
    expect(messaging.requestImportSrsData).not.toHaveBeenCalled();
  });
});
