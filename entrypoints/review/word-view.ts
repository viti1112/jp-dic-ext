import type { GenerateExamplesResult } from '@/utils/claude.ts';
import type { DictionaryEntry } from '@/utils/dictionary/types.ts';
import { conjugate, type Conjugation } from '@/utils/grammar/conjugate.ts';
import { grammarSummary, posLabel } from '@/utils/grammar/pos.ts';
import { requestAllSrsCards, requestEntry, requestGenerateExamples } from '@/utils/messaging.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { bindSpeak, contentRoot, escapeHtml, loadErrorHtml } from './view-utils.ts';

function grammarHtml(entry: DictionaryEntry): string {
  const { kind, group, transitivity, notes } = grammarSummary(entry);
  const rows: [string, string | null][] = [
    ['Type', kind],
    ['Group', group],
    ['Object', transitivity],
    ...notes.map((note): [string, string] => ['Note', note]),
  ];
  return `
    <section class="detail-section" aria-labelledby="grammar-title">
      <h2 id="grammar-title">Grammar</h2>
      <dl class="grammar-list">
        ${rows
          .filter((row): row is [string, string] => row[1] !== null)
          .map(([label, value]) => `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`)
          .join('')}
      </dl>
    </section>`;
}

function posChipsHtml(tags: readonly string[]): string {
  if (tags.length === 0) return '';
  return `<span class="pos-chips">${tags.map((tag) => `<span class="pos-chip" title="${escapeHtml(tag)}">${escapeHtml(posLabel(tag))}</span>`).join('')}</span>`;
}

function meaningsHtml(entry: DictionaryEntry): string {
  // JMdict repeats a sense's part of speech on the senses after it; show it again only where it changes.
  const shownTags = entry.senses.map((sense, index) =>
    index > 0 && sense.pos.join() === entry.senses[index - 1]!.pos.join() ? [] : sense.pos,
  );
  return `
    <section class="detail-section" aria-labelledby="meanings-title">
      <h2 id="meanings-title">Meanings</h2>
      <ol class="sense-list">
        ${entry.senses
          .map(
            (sense, index) => `
          <li>
            ${posChipsHtml(shownTags[index]!)}
            <span class="sense-glosses">${escapeHtml(sense.glosses.join('; '))}</span>
          </li>`,
          )
          .join('')}
      </ol>
    </section>`;
}

function formsHtml({ base, forms }: Conjugation): string {
  const row = (label: string, written: string, reading: string) => `
    <tr>
      <th scope="row">${escapeHtml(label)}</th>
      <td lang="ja"><span class="form-written">${escapeHtml(written)}</span>${written !== reading ? `<span class="form-reading">${escapeHtml(reading)}</span>` : ''}</td>
    </tr>`;
  return `
    <section class="detail-section" aria-labelledby="forms-title">
      <h2 id="forms-title">Forms</h2>
      <table class="forms-table">
        <tbody>
          ${row(base.label, base.written, base.reading)}
          ${forms.map((form) => row(form.label, form.written, form.reading)).join('')}
        </tbody>
      </table>
    </section>`;
}

const EXAMPLES_SECTION = `
  <section class="detail-section" aria-labelledby="examples-title">
    <h2 id="examples-title">Examples</h2>
    <p class="detail-hint">Example sentences are written by Claude, using your Anthropic API key from Settings.</p>
    <button type="button" class="secondary-btn" id="examples-btn">Show example sentences</button>
    <ul class="example-list" lang="ja" aria-live="polite"></ul>
    <div class="form-error" role="alert" id="examples-error"></div>
  </section>`;

function examplesError(result: Exclude<GenerateExamplesResult, { ok: true }>): string {
  switch (result.reason) {
    case 'no-api-key':
      return 'Add your Anthropic API key on the Settings page to get example sentences.';
    case 'unreachable':
      return 'Couldn’t reach Claude — check your connection and try again.';
    case 'rejected':
      return `Claude couldn’t write examples: ${result.message}`;
  }
}

function bindExamples(root: HTMLElement, card: SrsCard): void {
  const button = root.querySelector<HTMLButtonElement>('#examples-btn')!;
  const list = root.querySelector<HTMLUListElement>('.example-list')!;
  const error = root.querySelector<HTMLDivElement>('#examples-error')!;
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Writing examples…';
    error.textContent = '';
    const result = await requestGenerateExamples(card.headword, card.reading, card.glosses);
    if (!root.isConnected) return;
    if (result.ok) {
      list.innerHTML = result.sentences.map((sentence) => `<li>${escapeHtml(sentence)}</li>`).join('');
      button.textContent = 'More examples';
    } else {
      error.textContent = examplesError(result);
      button.textContent = 'Show example sentences';
    }
    button.disabled = false;
  });
}

/** One saved word in depth: grammar in plain words, every meaning, its conjugated forms, and example sentences on request. */
export async function showWord(isCurrent: () => boolean, cardId: number): Promise<void> {
  const cards = await requestAllSrsCards();
  if (!isCurrent()) return;
  if (cards === null) {
    contentRoot().innerHTML = loadErrorHtml('this word');
    return;
  }
  const card = cards.find((c) => c.id === cardId);
  if (!card) {
    contentRoot().innerHTML = `
      <div class="card">
        <div class="empty-state">This word isn’t in your list any more.</div>
        <a class="secondary-btn" href="#words">Back to My words</a>
      </div>`;
    return;
  }
  const entry = await requestEntry(card.entryId);
  if (!isCurrent()) return;
  const conjugation = entry && conjugate(entry);

  const content = contentRoot();
  content.innerHTML = `
    <div class="group-header">
      <a class="back-link" href="#words" data-action="back">← Back</a>
    </div>
    <article class="card word-detail">
      <header class="word-detail-head">
        <h1 class="headword" lang="ja">${escapeHtml(card.headword)}</h1>
        <span class="reading" lang="ja">${card.reading !== card.headword ? escapeHtml(card.reading) : ''}</span>
        <button type="button" class="speak-btn" data-speak title="Listen" aria-label="Listen">\u{1F50A}</button>
      </header>
      ${
        entry
          ? `${grammarHtml(entry)}${meaningsHtml(entry)}${conjugation ? formsHtml(conjugation) : ''}`
          : `<div class="glosses">${escapeHtml(card.glosses)}</div>
             <div class="empty-state">Grammar details aren’t available right now — the dictionary may still be loading. Try again in a minute.</div>`
      }
      ${EXAMPLES_SECTION}
    </article>`;
  bindSpeak(content, card);
  bindExamples(content, card);
  // Back to wherever the word was opened from (My words or a group), when there is such a place.
  content.querySelector<HTMLAnchorElement>('[data-action="back"]')!.addEventListener('click', (event) => {
    if (history.length > 1) {
      event.preventDefault();
      history.back();
    }
  });
}
