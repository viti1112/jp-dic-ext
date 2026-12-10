// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LookupPopup, popupShadowMode } from './lookup-popup.ts';

// jsdom marks every dispatched event untrusted; the real guard is covered
// separately in lookup-popup.trusted.test.ts.
vi.mock('@/utils/content/trusted-event.ts', () => ({ isTrustedEvent: () => true }));
import type { LookupMatch } from '@/utils/dictionary/lookup.ts';

const MATCH: LookupMatch = {
  matchedText: '読む',
  reasons: ['polite-negative'],
  entries: [
    { id: 1, kanji: ['読む'], readings: ['よむ'], priority: [], senses: [{ pos: ['v5m'], glosses: ['to read'] }] },
  ],
};

const noExamples = {
  tatoeba: async () => [],
  generate: async () => ({ ok: false as const, reason: 'unreachable' as const }),
};

const TATOEBA_SENTENCE = { senseIndex: 0, tatoebaId: 7, form: '読みました', japanese: '本を読みました。', english: 'I read a book.' };

function getPopupHost(): HTMLDivElement {
  return document.documentElement.querySelectorAll('div').item(document.documentElement.querySelectorAll('div').length - 1) as HTMLDivElement;
}

function getPopupElement(): HTMLDivElement {
  return getPopupHost().shadowRoot!.querySelector('.popup')!;
}

beforeEach(() => {
  document.documentElement.innerHTML = '';
});

describe('LookupPopup', () => {
  it('stays hidden/non-interactive until show()', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    const container = getPopupElement();
    expect(container.style.display).toBe('none');
    expect(container.style.pointerEvents).not.toBe('auto');
  });

  it('show() renders the headword, reading, and senses', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    popup.show(MATCH, 10, 20);

    const container = getPopupElement();
    expect(container.style.display).toBe('block');
    expect(container.querySelector('.headword')?.textContent).toBe('読む');
    expect(container.querySelector('.reading')?.textContent).toBe('よむ');
    expect(container.textContent).toContain('to read');
  });

  it('show() is a no-op while pinned, and hide() is too', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    popup.show(MATCH, 0, 0);
    popup.pin();

    popup.show({ ...MATCH, matchedText: 'other' }, 99, 99);
    const container = getPopupElement();
    expect(container.querySelector('.headword')?.textContent).toBe('読む'); // unchanged

    popup.hide();
    expect(container.style.display).toBe('block'); // still showing, hide() ignored while pinned
  });

  it('unpin() hides the popup and allows show()/hide() again', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    popup.show(MATCH, 0, 0);
    popup.pin();
    popup.unpin();

    const container = getPopupElement();
    expect(container.style.display).toBe('none');
    expect(popup.isPinned()).toBe(false);

    popup.show(MATCH, 0, 0);
    expect(container.style.display).toBe('block');
  });

  it('clicking the add-card button calls onAdd and reflects success', async () => {
    const onAdd = vi.fn(async () => ({ ok: true }));
    const popup = new LookupPopup(() => '+ Anki', onAdd, noExamples);
    popup.show(MATCH, 0, 0);
    popup.pin();

    const button = getPopupElement().querySelector<HTMLButtonElement>('.add-btn')!;
    expect(button.textContent).toBe('+ Anki');
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe('✓ Added'));
    expect(onAdd).toHaveBeenCalledWith(MATCH.entries[0], null);
  });

  it('shows no group picker without groups (or in Anki mode)', () => {
    const popup = new LookupPopup(() => '+ SRS', async () => ({ ok: true }), noExamples, () => ({ groups: [], selectedId: null, onSelect: () => {} }));
    popup.show(MATCH, 0, 0);
    expect(getPopupElement().querySelector('.group-select')).toBeNull();
    const anki = new LookupPopup(() => '+ Anki', async () => ({ ok: true }), noExamples);
    anki.show(MATCH, 0, 0);
    expect(getPopupElement().querySelector('.group-select')).toBeNull();
  });

  it('offers the groups next to "+ SRS", pre-selects the last one, and adds the word to the picked group', async () => {
    const onAdd = vi.fn(async () => ({ ok: true }));
    const onSelect = vi.fn();
    const groups = [
      { id: 3, name: 'Animals' },
      { id: 7, name: 'JLPT N5' },
    ];
    const popup = new LookupPopup(() => '+ SRS', onAdd, noExamples, () => ({ groups, selectedId: 7, onSelect }));
    popup.show(MATCH, 0, 0);

    const select = getPopupElement().querySelector<HTMLSelectElement>('.group-select')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['No group', 'Animals', 'JLPT N5']);
    expect(select.value).toBe('7');

    select.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(popup.isPinned()).toBe(true); // choosing a group must not let the popup vanish

    select.value = '3';
    select.dispatchEvent(new Event('change'));
    expect(onSelect).toHaveBeenCalledWith(3);

    getPopupElement().querySelector<HTMLButtonElement>('.add-btn')!.click();
    await vi.waitFor(() => expect(onAdd).toHaveBeenCalledWith(MATCH.entries[0], 3));
  });

  it('falls back to "No group" when the remembered group no longer exists', () => {
    const popup = new LookupPopup(() => '+ SRS', async () => ({ ok: true }), noExamples, () => ({
      groups: [{ id: 3, name: 'Animals' }],
      selectedId: 99,
      onSelect: () => {},
    }));
    popup.show(MATCH, 0, 0);
    expect(getPopupElement().querySelector<HTMLSelectElement>('.group-select')!.value).toBe('');
  });

  it('clicking the add-card button reflects a failure with the error message as the tooltip', async () => {
    const onAdd = vi.fn(async () => ({ ok: false, message: 'deck not found' }));
    const popup = new LookupPopup(() => '+ SRS', onAdd, noExamples);
    popup.show(MATCH, 0, 0);
    popup.pin();

    const button = getPopupElement().querySelector<HTMLButtonElement>('.add-btn')!;
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe('✗ Error'));
    expect(button.title).toBe('deck not found');
    expect(button.disabled).toBe(false); // retryable
  });

  it('renders a separate block per matched entry (homographs), each with its own add button', () => {
    const homographMatch: LookupMatch = {
      matchedText: 'はし',
      reasons: [],
      entries: [
        { id: 1, kanji: ['橋'], readings: ['はし'], priority: ['nf05'], senses: [{ pos: ['n'], glosses: ['bridge'] }] },
        { id: 2, kanji: ['箸'], readings: ['はし'], priority: ['nf19'], senses: [{ pos: ['n'], glosses: ['chopsticks'] }] },
      ],
    };
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    popup.show(homographMatch, 0, 0);

    const container = getPopupElement();
    const entries = container.querySelectorAll('.entry');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.querySelector('.headword')?.textContent).toBe('橋');
    expect(entries[1]?.querySelector('.headword')?.textContent).toBe('箸');
    expect(container.querySelectorAll('.add-btn')).toHaveLength(2);
  });

  it('clamps position so the popup never renders off-screen', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    const container = getPopupElement();
    Object.defineProperty(container, 'offsetWidth', { value: 360, configurable: true });
    Object.defineProperty(container, 'offsetHeight', { value: 150, configurable: true });
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 600);

    // Near the bottom-right corner - unclamped this would put the popup
    // partly off-screen (x + 360 > 800, y + 20 + 150 > 600).
    popup.show(MATCH, 790, 590);

    expect(parseInt(container.style.left)).toBe(800 - 360);
    expect(parseInt(container.style.top)).toBe(600 - 150);

    vi.unstubAllGlobals();
  });

  it('show() with an anchor places the popup right under the hovered character, or above it when there is no room below', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    const container = getPopupElement();
    Object.defineProperty(container, 'offsetWidth', { value: 360, configurable: true });
    Object.defineProperty(container, 'offsetHeight', { value: 150, configurable: true });
    vi.stubGlobal('innerWidth', 800);
    vi.stubGlobal('innerHeight', 600);

    popup.show(MATCH, 115, 110, { left: 100, top: 100, right: 120, bottom: 120 });
    expect(parseInt(container.style.left)).toBe(100);
    expect(parseInt(container.style.top)).toBe(124);

    popup.show(MATCH, 115, 510, { left: 100, top: 500, right: 120, bottom: 520 });
    expect(parseInt(container.style.top)).toBe(500 - 4 - 150);

    vi.unstubAllGlobals();
  });

  it('getBounds() is null while hidden and a box while shown', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    expect(popup.getBounds()).toBeNull();
    popup.show(MATCH, 0, 0);
    expect(popup.getBounds()).toEqual(expect.objectContaining({ left: expect.any(Number), bottom: expect.any(Number) }));
    popup.hide();
    expect(popup.getBounds()).toBeNull();
  });

  it('containsEventTarget() is true for the popup host itself, false for anything else', () => {
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    const host = getPopupHost();
    expect(popup.containsEventTarget(host)).toBe(true);
    expect(popup.containsEventTarget(document.body)).toBe(false);
    expect(popup.containsEventTarget(null)).toBe(false);
  });

  it('caps its own height to the viewport and scrolls internally, rather than overflowing off-screen', () => {
    new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    const style = document.documentElement.querySelector('div')!.shadowRoot!.querySelector('style')!.textContent!;
    expect(style).toMatch(/max-height:\s*calc\(100vh/);
    expect(style).toMatch(/overflow-y:\s*auto/);
  });

  it('shows Tatoeba sentences right away, with the word marked, their translation and the source - no button', async () => {
    const tatoeba = vi.fn(async () => [TATOEBA_SENTENCE]);
    const generate = vi.fn(noExamples.generate);
    const popup = new LookupPopup(() => '+ Anki', async () => ({ ok: true }), { tatoeba, generate });
    popup.show(MATCH, 0, 0);
    const container = getPopupElement();
    expect(container.querySelector<HTMLButtonElement>('.example-btn')!.hidden).toBe(true); // no flash of a button about to vanish
    await vi.waitFor(() => expect(container.querySelector('.example-line mark')?.textContent).toBe('読みました'));
    expect(tatoeba).toHaveBeenCalledWith(MATCH.entries[0]);
    expect(container.querySelector('.example-line [lang="ja"]')!.textContent).toBe('本を読みました。');
    expect(container.querySelector('.example-en')!.textContent).toBe('I read a book.');
    expect(container.querySelector('.example-source')!.textContent).toContain('Tatoeba');
    expect(container.querySelector('.example-btn')).toBeNull();
    expect(generate).not.toHaveBeenCalled(); // Claude is never asked on its own - it costs API credit
  });

  it('drops Tatoeba sentences that arrive after the popup moved on to another word', async () => {
    let resolve: (s: (typeof TATOEBA_SENTENCE)[]) => void = () => {};
    const tatoeba = vi.fn(() => new Promise<(typeof TATOEBA_SENTENCE)[]>((r) => (resolve = r)));
    const popup = new LookupPopup(() => '+ Anki', async () => ({ ok: true }), { ...noExamples, tatoeba });
    popup.show(MATCH, 0, 0);
    const first = resolve;
    popup.show(MATCH, 0, 0);
    first([TATOEBA_SENTENCE]);
    await Promise.resolve();
    await Promise.resolve();
    expect(getPopupElement().querySelector('.example-line')).toBeNull();
  });

  it('without Tatoeba sentences, "Example" asks Claude and renders its sentences, then removes the button', async () => {
    const generate = vi.fn(async () => ({ ok: true as const, sentences: ['本を読む。', '新聞を読みます。'] }));
    const popup = new LookupPopup(() => '+ Anki', async () => ({ ok: true }), { tatoeba: async () => { throw new Error('offline'); }, generate });
    popup.show(MATCH, 0, 0);
    popup.pin();

    const container = getPopupElement();
    const button = container.querySelector<HTMLButtonElement>('.example-btn')!;
    await vi.waitFor(() => expect(button.hidden).toBe(false));
    button.click();
    await vi.waitFor(() => expect(container.querySelector('.examples')?.textContent).toContain('本を読む。'));
    expect(generate).toHaveBeenCalledWith(MATCH.entries[0]);
    expect(container.querySelector('.example-btn')).toBeNull(); // asked once, no point asking again
  });

  it('clicking "Example" with no API key configured shows a helpful message and becomes retryable after a cooldown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const generate = vi.fn(async () => ({ ok: false as const, reason: 'no-api-key' as const }));
    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      { tatoeba: async () => [], generate },
    );
    popup.show(MATCH, 0, 0);
    popup.pin();

    const container = getPopupElement();
    const button = container.querySelector<HTMLButtonElement>('.example-btn')!;
    button.click();
    await vi.waitFor(() => expect(container.querySelector('.examples')?.textContent).toContain('settings'));
    expect(button.disabled).toBe(true); // not immediately retryable - avoids spamming the API on repeat failures

    await vi.advanceTimersByTimeAsync(3000);
    expect(button.disabled).toBe(false); // retryable once the cooldown passes

    vi.useRealTimers();
  });

  it('shows the kanji block with the reading the word uses when the match carries kanji data', () => {
    new LookupPopup(() => '+ Anki', async () => ({ ok: true }), noExamples).show(
      { ...MATCH, kanji: [{ literal: '読', on: ['ドク'], kun: ['よ.む'], meanings: ['read'], strokes: 14, grade: 2 }] },
      10,
      10,
    );
    const container = getPopupElement();
    expect(container.querySelector('.kanji-char')?.textContent).toBe('読');
    expect(container.querySelector('.kanji-reading.used')?.textContent).toBe('よむ');
  });

  it('speaking a word calls speechSynthesis with the reading, not the kanji', () => {
    const spoken: { text: string; lang: string }[] = [];
    vi.stubGlobal('speechSynthesis', {
      cancel: vi.fn(),
      speak: vi.fn((u: { text: string; lang: string }) => spoken.push({ text: u.text, lang: u.lang })),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        lang = '';
        constructor(text: string) {
          this.text = text;
        }
      },
    );

    const popup = new LookupPopup(
      () => '+ Anki',
      async () => ({ ok: true }),
      noExamples,
    );
    popup.show(MATCH, 0, 0);
    popup.pin();

    getPopupElement().querySelector<HTMLButtonElement>('.speak-btn')!.click();
    expect(spoken).toEqual([{ text: 'よむ', lang: 'ja-JP' }]);

    vi.unstubAllGlobals();
  });

  it('uses a closed shadow root unless built for the end-to-end tests, so pages can’t read or drive it', () => {
    expect(popupShadowMode(undefined)).toBe('closed');
    expect(popupShadowMode('false')).toBe('closed');
    expect(popupShadowMode('true')).toBe('open');

    new LookupPopup(() => '+ SRS', async () => ({ ok: true }), noExamples, () => null, 'closed');
    expect(getPopupHost().shadowRoot).toBeNull();
  });

  it('marks Japanese text as lang="ja" inside an English popup, and labels the speak button', () => {
    const popup = new LookupPopup(() => '+ SRS', async () => ({ ok: true }), noExamples);
    popup.show(MATCH, 0, 0);
    const container = getPopupElement();
    expect(container.lang).toBe('en');
    expect(container.querySelector<HTMLElement>('.headword')!.lang).toBe('ja');
    expect(container.querySelector<HTMLElement>('.reading')!.lang).toBe('ja');
    expect(container.querySelector('.speak-btn')!.getAttribute('aria-label')).toBe('Listen');
  });
});
