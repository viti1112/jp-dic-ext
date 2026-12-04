import { requestExportSrsData, requestImportSrsData } from '@/utils/messaging.ts';
import type { ImportFailure, ImportResult } from '@/utils/srs/backup.ts';

/** Largest backup file accepted - far above any real word list, small enough to never stall the page parsing it. */
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

const IMPORT_ERRORS: Record<ImportFailure, string> = {
  'not-a-backup': 'That file isn’t a KanjiFlow backup.',
  invalid: 'That backup file is damaged — nothing was imported.',
  'too-large': 'That backup is too large to import.',
  failed: 'Couldn’t import the backup — please try again.',
};

export const BACKUP_SECTION_HTML = `
  <section class="section">
    <h2 class="section-label">Your words</h2>
    <div class="button-row">
      <button type="button" class="action-btn" id="export-words">Back up words</button>
      <input type="file" id="import-words" accept="application/json,.json" class="visually-hidden" />
      <label class="action-btn secondary" for="import-words">Restore from backup</label>
    </div>
    <p class="section-help">Your saved words and groups live only in this browser and are deleted with the extension. A backup is a small file you can keep, or restore in another browser. Restoring adds to what you have — nothing is overwritten.</p>
    <p class="save-hint" id="backup-hint" role="status"></p>
  </section>
`;

/** Today's date as YYYY-MM-DD, for the backup's file name. */
function dateStamp(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function describeImport(result: ImportResult): string {
  if (!result.ok) return IMPORT_ERRORS[result.reason];
  const parts = [`${result.addedWords} new ${result.addedWords === 1 ? 'word' : 'words'}`];
  if (result.updatedWords > 0) parts.push(`${result.updatedWords} added to more groups`);
  if (result.addedGroups > 0) parts.push(`${result.addedGroups} new ${result.addedGroups === 1 ? 'group' : 'groups'}`);
  return `Restored: ${parts.join(', ')}.`;
}

async function exportWords(hint: HTMLElement): Promise<void> {
  const backup = await requestExportSrsData();
  if (!backup) {
    hint.textContent = 'Couldn’t create the backup — please try again.';
    return;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `kanjiflow-words-${dateStamp()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  hint.textContent = `Backed up ${backup.cards.length} ${backup.cards.length === 1 ? 'word' : 'words'}.`;
}

async function importWords(file: File, hint: HTMLElement): Promise<void> {
  if (file.size > MAX_BACKUP_BYTES) {
    hint.textContent = IMPORT_ERRORS['too-large'];
    return;
  }
  let data: unknown;
  try {
    data = JSON.parse(await file.text());
  } catch {
    hint.textContent = IMPORT_ERRORS['not-a-backup'];
    return;
  }
  hint.textContent = 'Restoring…';
  hint.textContent = describeImport(await requestImportSrsData(data));
}

/** Wires up the section's buttons; call once BACKUP_SECTION_HTML is in the page. */
export function initBackupSection(root: ParentNode = document): void {
  const hint = root.querySelector<HTMLElement>('#backup-hint')!;
  const exportButton = root.querySelector<HTMLButtonElement>('#export-words')!;
  const importInput = root.querySelector<HTMLInputElement>('#import-words')!;

  exportButton.addEventListener('click', () => {
    exportButton.disabled = true;
    exportWords(hint)
      .catch(() => {
        hint.textContent = 'Couldn’t create the backup — please try again.';
      })
      .finally(() => {
        exportButton.disabled = false;
      });
  });

  importInput.addEventListener('change', () => {
    const file = importInput.files?.[0];
    importInput.value = ''; // picking the same file again still fires `change`
    if (!file) return;
    importWords(file, hint).catch(() => {
      hint.textContent = IMPORT_ERRORS.failed;
    });
  });
}
