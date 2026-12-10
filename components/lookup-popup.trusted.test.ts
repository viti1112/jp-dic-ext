// @vitest-environment jsdom
// Deliberately does NOT mock utils/content/trusted-event.ts (unlike
// lookup-popup.test.ts): every event jsdom dispatches is untrusted, exactly
// like one a page script dispatches, so this checks the real guard.
import { describe, expect, it, vi } from 'vitest';
import { LookupPopup } from './lookup-popup.ts';
import type { LookupMatch } from '@/utils/dictionary/lookup.ts';

const MATCH: LookupMatch = {
  matchedText: '読む',
  reasons: [],
  entries: [{ id: 1, kanji: ['読む'], readings: ['よむ'], priority: [], senses: [{ pos: ['v5m'], glosses: ['to read'] }] }],
};

describe('LookupPopup with script-dispatched (untrusted) clicks', () => {
  it('ignores them on the add-card, example and speak buttons', () => {
    const onAdd = vi.fn(async () => ({ ok: true as const }));
    const generate = vi.fn(async () => ({ ok: true as const, sentences: ['本を読む。'] }));
    const speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { cancel: vi.fn(), speak });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});

    const popup = new LookupPopup(() => '+ SRS', onAdd, { tatoeba: async () => [], generate });
    popup.show(MATCH, 0, 0);
    popup.pin();
    const root = document.documentElement.querySelector('div')!.shadowRoot!;

    root.querySelector<HTMLButtonElement>('.add-btn')!.click();
    root.querySelector<HTMLButtonElement>('.example-btn')!.click();
    root.querySelector<HTMLButtonElement>('.speak-btn')!.click();

    expect(onAdd).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
