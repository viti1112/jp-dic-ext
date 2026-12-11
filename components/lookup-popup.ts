import type { GenerateExamplesResult } from '@/utils/claude.ts';
import { splitAroundForm } from '@/utils/examples/store.ts';
import type { ExampleSentence } from '@/utils/examples/types.ts';
import { entryDisplayFields } from '@/utils/dictionary/display.ts';
import type { DictionaryEntry } from '@/utils/dictionary/types.ts';
import { MAX_MATCHED_ENTRIES } from '@/utils/dictionary/lookup.ts';
import type { LookupMatch } from '@/utils/dictionary/lookup.ts';
import type { Box } from '@/utils/content/hover-zone.ts';
import { isTrustedEvent } from '@/utils/content/trusted-event.ts';
import { speakJapanese } from '@/utils/tts.ts';
import { KANJI_STYLES, renderKanjiBlock } from './kanji-block.ts';

const POPUP_STYLES = `
  :host { all: initial; }
  .popup {
    position: fixed;
    z-index: 2147483647;
    max-width: 360px;
    /* A large homograph match (several entries, each with senses and an
       example) can be taller than a short browser window - without a cap
       the popup would render past the bottom of the viewport with no way
       to reach its own lower content, even with show()'s x/y clamping
       (clamping only repositions the popup, it can't shrink it). */
    max-height: calc(100vh - 20px);
    overflow-y: auto;
    background: #1e1e1e;
    color: #f0f0f0;
    border-radius: 6px;
    padding: 10px 12px;
    font: 14px / 1.5 -apple-system, system-ui, sans-serif;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .entry { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); }
  .entry:last-child { margin-bottom: 0; padding-bottom: 0; border-bottom: none; }
  .headword { font-size: 18px; font-weight: 600; }
  .reading { color: #9ad1ff; margin-left: 6px; font-size: 14px; }
  .sense { flex: 1 0 100%; margin-top: 5px; font-size: 14px; }
  .pos { color: #8ecb8e; font-size: 11px; margin-right: 6px; }
  .group-select {
    margin-left: auto;
    max-width: 120px;
    pointer-events: auto;
    cursor: pointer;
    font: inherit;
    font-size: 11px;
    color: #f0f0f0;
    background: #2b2b2b;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 4px;
    padding: 2px 4px;
  }
  .group-select + .add-btn { margin-left: 4px; }
  .add-btn {
    margin-left: auto;
    pointer-events: auto;
    cursor: pointer;
    background: #3461ea;
    color: #ffffff;
    border: none;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    padding: 3px 8px;
  }
  .add-btn:disabled { opacity: 0.6; cursor: default; }
  .speak-btn {
    pointer-events: auto;
    cursor: pointer;
    background: none;
    border: none;
    color: #9ad1ff;
    font-size: 13px;
    padding: 0 4px;
    line-height: 1;
  }
  .example-btn {
    pointer-events: auto;
    cursor: pointer;
    background: none;
    border: 1px solid rgba(255, 255, 255, 0.25);
    color: #cfcfcf;
    border-radius: 4px;
    font-size: 10px;
    padding: 2px 6px;
    margin-left: 4px;
  }
  .example-btn[hidden] { display: none; }
  .example-btn:disabled { opacity: 0.6; cursor: default; }
  .examples { flex: 1 0 100%; margin-top: 6px; font-size: 13px; color: #cfcfcf; }
  .examples:empty { display: none; }
  .example-line + .example-line { margin-top: 6px; }
  .example-line mark { color: inherit; background: rgba(154, 209, 255, 0.22); border-radius: 2px; padding: 0 1px; }
  .example-en { color: #a8a8a8; font-size: 12px; }
  .example-source { margin-top: 4px; color: #9a9a9a; font-size: 10px; } /* 6:1 on the popup's #1e1e1e */
${KANJI_STYLES}`;

/**
 * Backend-agnostic outcome of "add this entry to whatever review system is
 * active" (Anki or the mini-SRS) - the popup only needs to know whether it
 * worked and, if not, what to show as the error tooltip. Each backend maps
 * its own richer result/error type down to this shape in entrypoints/content.ts.
 */
export interface AddCardOutcome {
  ok: boolean;
  message?: string;
}

/** `groupId`: the word group picked next to the add button, or null for none. */
type AddCardHandler = (entry: DictionaryEntry, groupId: number | null) => Promise<AddCardOutcome>;

/** The word groups offered next to the add button (mini-SRS only); null hides the picker. */
export interface GroupChoice {
  groups: readonly { id: number; name: string }[];
  /** Pre-selected group - the one last picked, so adding several words to one group stays one click each. */
  selectedId: number | null;
  onSelect: (groupId: number | null) => void;
}

interface RenderContext {
  getButtonLabel: () => string;
  onAdd: AddCardHandler;
  examples: ExampleSources;
  /** Re-places the popup after content arriving later (the examples) changed its size. */
  relayout: () => void;
  groupChoice: GroupChoice | null;
  /** Pins the popup - used when the user starts choosing a group, so it can't vanish mid-choice. */
  pin: () => void;
}
/**
 * Where the popup's example sentences come from: Tatoeba's (bundled, offline,
 * free), shown as soon as the popup opens; for words Tatoeba lacks, an
 * "Example" button asks Claude - only on click, since that spends API credit.
 */
export interface ExampleSources {
  tatoeba: (entry: DictionaryEntry) => Promise<ExampleSentence[]>;
  generate: (entry: DictionaryEntry) => Promise<GenerateExamplesResult>;
}

/**
 * A single Shadow-DOM-isolated popup element, created once per content
 * script injection and reused for every lookup (shown/hidden/repositioned)
 * rather than recreated per hover - so host-page CSS can never bleed in
 * regardless of how aggressively the page resets styles.
 *
 * Starts non-interactive (`pointer-events: none`) so it never blocks normal
 * page clicks while just passively following the cursor; `pin()` switches it
 * to interactive so its per-entry add-card button becomes clickable, and
 * freezes it in place (ignoring further `show()`/`hide()` calls) until `unpin()`.
 */
export class LookupPopup {
  private readonly host: HTMLDivElement;
  private readonly container: HTMLDivElement;
  private readonly getButtonLabel: () => string;
  private readonly onAdd: AddCardHandler;
  private readonly examples: ExampleSources;
  private readonly getGroupChoice: () => GroupChoice | null;
  private pinned = false;
  private placement: { x: number; y: number; anchor?: Box } | null = null;

  constructor(
    getButtonLabel: () => string,
    onAdd: AddCardHandler,
    examples: ExampleSources,
    getGroupChoice: () => GroupChoice | null = () => null,
    shadowMode: ShadowRootMode = popupShadowMode(import.meta.env.VITE_OPEN_SHADOW_ROOT),
  ) {
    this.getButtonLabel = getButtonLabel;
    this.onAdd = onAdd;
    this.examples = examples;
    this.getGroupChoice = getGroupChoice;
    this.host = document.createElement('div');
    const shadow = this.host.attachShadow({ mode: shadowMode });

    const style = document.createElement('style');
    style.textContent = POPUP_STYLES;

    this.container = document.createElement('div');
    this.container.className = 'popup';
    this.container.lang = 'en'; // the page around it may well be lang="ja"; Japanese parts set their own lang below
    this.container.style.display = 'none';

    shadow.append(style, this.container);
    document.documentElement.append(this.host);
  }

  isPinned(): boolean {
    return this.pinned;
  }

  /**
   * True if `target` is anywhere inside this popup - a click event that
   * crosses the shadow boundary is retargeted to `host` itself (the shadow
   * root is open in test builds, but `target` as seen by a listener outside the
   * tree is still the host element, not whatever was actually clicked
   * inside it), so comparing against `host` covers every click inside the
   * popup without needing `composedPath()`.
   */
  containsEventTarget(target: EventTarget | null): boolean {
    return target === this.host;
  }

  /**
   * Shows `match` near the cursor at (`x`, `y`) or, given the hovered
   * character's box as `anchor`, directly under (or above) that character.
   */
  show(match: LookupMatch, x: number, y: number, anchor?: Box): void {
    if (this.pinned) return;
    this.container.replaceChildren(
      ...renderMatch(match, {
        getButtonLabel: this.getButtonLabel,
        onAdd: this.onAdd,
        examples: this.examples,
        relayout: () => this.place(),
        groupChoice: this.getGroupChoice(),
        pin: () => this.pin(),
      }),
    );
    this.placement = { x, y, anchor };
    this.place();
  }

  private place(): void {
    if (!this.placement) return;
    const { x, y, anchor } = this.placement;
    // Render off-screen first to measure the popup's actual size (depends on
    // how much text this particular match has) before clamping x/y to the
    // viewport - otherwise a popup near the right or bottom edge would
    // render partly or fully off-screen, unreachable to click.
    this.container.style.left = '0px';
    this.container.style.top = '0px';
    this.container.style.display = 'block';
    const { offsetWidth, offsetHeight } = this.container;
    let left = x;
    let top = y + 20;
    if (anchor) {
      // Right under the hovered character, so moving the cursor straight
      // down from the word lands in the popup (see isInHoverZone); flipped
      // above it when there is no room below.
      left = anchor.left;
      top = anchor.bottom + ANCHOR_GAP_PX;
      const above = anchor.top - ANCHOR_GAP_PX - offsetHeight;
      if (top + offsetHeight > window.innerHeight && above >= 0) top = above;
    }
    const clampedX = Math.max(0, Math.min(left, window.innerWidth - offsetWidth));
    const clampedY = Math.max(0, Math.min(top, window.innerHeight - offsetHeight));
    this.container.style.left = `${clampedX}px`;
    this.container.style.top = `${clampedY}px`;
  }

  /** The popup's box on screen, or null while it is hidden. */
  getBounds(): Box | null {
    if (this.container.style.display === 'none') return null;
    const { left, top, right, bottom } = this.container.getBoundingClientRect();
    return { left, top, right, bottom };
  }

  hide(): void {
    if (this.pinned) return;
    this.placement = null;
    this.container.style.display = 'none';
  }

  pin(): void {
    this.pinned = true;
    this.container.style.pointerEvents = 'auto';
  }

  unpin(): void {
    this.pinned = false;
    this.container.style.pointerEvents = 'none';
    this.placement = null;
    this.container.style.display = 'none';
  }
}

/** Space between the hovered character and the popup placed under it. */
const ANCHOR_GAP_PX = 4;

const MAX_SENSES_PER_ENTRY = 2;

/**
 * Each matching entry (there can be more than one for a homograph, e.g.
 * 橋/箸/端 all read はし) gets its own block with its own headword+reading
 * and add-card button, so its senses are never mistaken for belonging to a
 * different entry.
 */
/**
 * The popup's shadow root is closed in the shipped extension, so the page
 * it sits in can't read which words the user looks up or reach in and
 * change the group picker. A build made for the end-to-end tests
 * (VITE_OPEN_SHADOW_ROOT=true) opens it, since Playwright can't see inside
 * a closed one.
 */
export function popupShadowMode(openForTests: string | undefined): ShadowRootMode {
  return openForTests === 'true' ? 'open' : 'closed';
}

function renderMatch(match: LookupMatch, context: RenderContext): Node[] {
  return match.entries.slice(0, MAX_MATCHED_ENTRIES).map((entry) => renderEntry(entry, match, context));
}

function renderEntry(
  entry: DictionaryEntry,
  { matchedText, kanji }: LookupMatch,
  { getButtonLabel, onAdd, examples, relayout, groupChoice, pin }: RenderContext,
): HTMLDivElement {
  const entryEl = document.createElement('div');
  entryEl.className = 'entry';

  const { headword: entryHeadword, reading, showReading } = entryDisplayFields(entry);

  const headword = document.createElement('span');
  headword.className = 'headword';
  headword.lang = 'ja';
  headword.textContent = entryHeadword || matchedText;
  entryEl.append(headword);

  if (showReading) {
    const readingEl = document.createElement('span');
    readingEl.className = 'reading';
    readingEl.lang = 'ja';
    readingEl.textContent = reading;
    entryEl.append(readingEl);
  }

  // Speak the kana reading, not the kanji headword - a kanji can have
  // several readings, so the reading is the one unambiguous source of
  // pronunciation here (entryDisplayFields falls back to the headword
  // itself only for the rare entry with no reading at all).
  entryEl.append(renderSpeakButton(reading || entryHeadword));

  const examplesEl = document.createElement('div');
  examplesEl.className = 'examples';
  const exampleButton = renderExampleButton(entry, examples.generate, examplesEl);
  entryEl.append(exampleButton);
  showTatoebaExamples(entry, examples.tatoeba, examplesEl, exampleButton, relayout);

  const groupSelect = groupChoice && groupChoice.groups.length > 0 ? renderGroupSelect(groupChoice, pin) : null;
  if (groupSelect) entryEl.append(groupSelect);
  entryEl.append(renderAddButton(entry, getButtonLabel, (e) => onAdd(e, groupSelect && groupSelect.value ? Number(groupSelect.value) : null)));

  for (const sense of entry.senses.slice(0, MAX_SENSES_PER_ENTRY)) {
    const senseEl = document.createElement('div');
    senseEl.className = 'sense';

    const pos = document.createElement('span');
    pos.className = 'pos';
    pos.textContent = sense.pos.join(',');

    senseEl.append(pos, document.createTextNode(sense.glosses.join('; ')));
    entryEl.append(senseEl);
  }

  const kanjiBlock = renderKanjiBlock(entryHeadword, reading, kanji);
  if (kanjiBlock) entryEl.append(kanjiBlock);

  entryEl.append(examplesEl);

  return entryEl;
}

function renderSpeakButton(text: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'speak-btn';
  button.title = 'Listen';
  button.setAttribute('aria-label', 'Listen');
  button.textContent = '\u{1F50A}'; // 🔊

  button.addEventListener('click', (event) => {
    event.stopPropagation(); // same reason as the add-card button: don't let this double as a pin-click
    if (!isTrustedEvent(event)) return;
    speakJapanese(text);
  });

  return button;
}

function renderTatoebaLine(sentence: ExampleSentence): HTMLDivElement {
  const line = document.createElement('div');
  line.className = 'example-line';
  const japanese = document.createElement('div');
  japanese.lang = 'ja';
  const { before, word, after } = splitAroundForm(sentence);
  const mark = document.createElement('mark');
  mark.textContent = word;
  japanese.append(before, ...(word ? [mark] : []), after);
  const english = document.createElement('div');
  english.className = 'example-en';
  english.textContent = sentence.english;
  line.append(japanese, english);
  return line;
}

function renderTatoebaCredit(): HTMLDivElement {
  const credit = document.createElement('div');
  credit.className = 'example-source';
  credit.textContent = 'Sentences: Tatoeba (CC BY 2.0 FR)';
  return credit;
}

function errorMessageFor(result: Exclude<GenerateExamplesResult, { ok: true }>): string {
  switch (result.reason) {
    case 'no-api-key':
      return 'Add an Anthropic API key in the extension’s settings.';
    case 'unreachable':
      return 'Couldn’t reach the Claude API.';
    case 'rejected':
      return result.message;
  }
}

// After a failed request, the button stays disabled for a moment before
// becoming retryable - without this, a user (or an impatient double-click)
// could fire off repeated Claude API requests back-to-back on every
// rejection (e.g. a bad key rejecting instantly every time), each one
// spending real API credit for no new information.
const RETRY_COOLDOWN_MS = 3000;

/**
 * Fills in Tatoeba's sentences right away; the Claude button stays hidden
 * meanwhile and appears only for words Tatoeba has none for. A popup
 * re-rendered for another word before the answer arrives just drops it.
 */
function showTatoebaExamples(
  entry: DictionaryEntry,
  tatoeba: ExampleSources['tatoeba'],
  examplesEl: HTMLDivElement,
  button: HTMLButtonElement,
  relayout: () => void,
): void {
  button.hidden = true;
  tatoeba(entry)
    .catch((): ExampleSentence[] => [])
    .then((sentences) => {
      if (!examplesEl.isConnected) return;
      if (sentences.length === 0) {
        button.hidden = false;
        return;
      }
      examplesEl.replaceChildren(...sentences.map(renderTatoebaLine), renderTatoebaCredit());
      button.remove();
      relayout();
    });
}

function renderExampleButton(
  entry: DictionaryEntry,
  generate: ExampleSources['generate'],
  examplesEl: HTMLDivElement,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'example-btn';
  button.textContent = 'Example';

  const resetWithError = (message: string) => {
    button.textContent = 'Example';
    examplesEl.textContent = message;
    setTimeout(() => {
      button.disabled = false;
    }, RETRY_COOLDOWN_MS);
  };

  button.addEventListener('click', (event) => {
    event.stopPropagation(); // same reason as the other buttons: don't let this double as a pin-click
    if (!isTrustedEvent(event)) return; // a page script must not spend the user's API credit
    if (button.disabled) return;

    button.disabled = true;
    button.textContent = '…';
    generate(entry)
      .then((result) => {
        if (result.ok) {
          examplesEl.lang = 'ja';
          examplesEl.textContent = result.sentences.join(' / ');
          button.remove(); // no point asking Claude twice for the same entry
        } else {
          resetWithError(errorMessageFor(result));
        }
      })
      .catch(() => resetWithError('Couldn’t reach the extension’s background process.'));
  });

  return button;
}

/**
 * "Which group should this word go into?" - shown next to the add button
 * when the user has groups. Opening it pins the popup: a native dropdown
 * takes the cursor away from the page, and the popup must still be there
 * when the user comes back to press the add button.
 */
function renderGroupSelect(choice: GroupChoice, pin: () => void): HTMLSelectElement {
  const select = document.createElement('select');
  select.className = 'group-select';
  select.title = 'Add to group';
  select.setAttribute('aria-label', 'Add to group');
  const none = document.createElement('option');
  none.value = '';
  none.textContent = 'No group';
  select.append(none);
  for (const group of choice.groups) {
    const option = document.createElement('option');
    option.value = String(group.id);
    option.textContent = group.name;
    select.append(option);
  }
  select.value = choice.selectedId !== null && choice.groups.some((g) => g.id === choice.selectedId) ? String(choice.selectedId) : '';
  const pinOnTrusted = (event: Event) => {
    event.stopPropagation(); // never let this count as a click on the page underneath
    if (isTrustedEvent(event)) pin();
  };
  select.addEventListener('mousedown', pinOnTrusted);
  select.addEventListener('click', (event) => event.stopPropagation());
  select.addEventListener('focus', pinOnTrusted);
  select.addEventListener('change', (event) => {
    if (!isTrustedEvent(event)) return;
    choice.onSelect(select.value ? Number(select.value) : null);
  });
  return select;
}

function renderAddButton(
  entry: DictionaryEntry,
  getButtonLabel: () => string,
  onAdd: (entry: DictionaryEntry) => Promise<AddCardOutcome>,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'add-btn';
  button.textContent = getButtonLabel();

  button.addEventListener('click', (event) => {
    // Stop this from reaching the content script's document-level click
    // listener - that listener's job is pinning an unpinned popup, and this
    // button is only clickable once already pinned.
    event.stopPropagation();
    if (!isTrustedEvent(event)) return; // only the user, not a page script, decides what gets added
    if (button.disabled) return;

    setButtonState(button, { text: '...', disabled: true });
    onAdd(entry)
      .then((result) => {
        if (result.ok) {
          setButtonState(button, { text: '✓ Added', disabled: true });
        } else {
          setButtonState(button, { text: '✗ Error', disabled: false, title: result.message ?? 'Unknown error.' });
        }
      })
      .catch(() => {
        // The message itself failed to round-trip (e.g. the extension was
        // reloaded/updated mid-click) - leave the button retryable rather
        // than stuck on "..." forever with no way to tell what happened.
        setButtonState(button, { text: '✗ Error', disabled: false, title: 'Could not reach the extension background.' });
      });
  });

  return button;
}

function setButtonState(button: HTMLButtonElement, state: { text: string; disabled: boolean; title?: string }): void {
  button.textContent = state.text;
  button.disabled = state.disabled;
  button.title = state.title ?? '';
}
