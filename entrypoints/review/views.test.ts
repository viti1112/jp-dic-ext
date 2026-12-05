// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { registerMessageHandlers } from '@/utils/messaging.ts';
import { exportSrsData, importSrsData } from '@/utils/srs/backup.ts';
import { addCardIfNew, countDueCards, deleteCard, getAllCards, getDueCards, openSrsDB, reviewCardById, type SrsDB } from '@/utils/srs/db.ts';
import { runGroupOperation } from '@/utils/srs/group-operations.ts';
import { createGroup, getGroupCards, getGroups } from '@/utils/srs/groups.ts';
import { createCard } from '@/utils/srs/scheduler.ts';
import type { FakeRuntime } from '@/utils/testing/fake-runtime.ts';
import { showDueReview } from './due-view.ts';
import { showGroup, showGroups } from './groups-view.ts';
import { showPractice } from './practice-view.ts';
import { showWord } from './word-view.ts';
import { showWordList } from './words-view.ts';
import type { DictionaryEntry } from '@/utils/dictionary/types.ts';
import type { GenerateExamplesResult } from '@/utils/claude.ts';
import type { ExampleSentence } from '@/utils/examples/types.ts';

vi.mock('wxt/browser', async () => {
  const { createFakeRuntime } = await import('@/utils/testing/fake-runtime.ts');
  return { browser: { runtime: createFakeRuntime() } };
});
vi.mock('@/utils/tts.ts', () => ({ speakJapanese: vi.fn() }));

const runtime = browser.runtime as unknown as FakeRuntime;
const NOW = Date.now();
const always = () => true;
let db: SrsDB;
let failNext: string | null = null;
let examplesResult: GenerateExamplesResult = { ok: false, reason: 'no-api-key' };
const EXAMPLES = new Map<number, ExampleSentence[]>([
  [1, [
    { senseIndex: 0, tatoebaId: 111, form: '読みました', japanese: '本を読みました。', english: 'I read a book.' },
    { senseIndex: 1, tatoebaId: 222, form: '読む', japanese: '心を読む。', english: 'To read minds.' },
  ]],
]);
const ENTRIES = new Map<number, DictionaryEntry>([
  [1, { id: 1, kanji: ['読む'], readings: ['よむ'], priority: [], senses: [{ pos: ['v5m', 'vt'], glosses: ['to read'] }, { pos: ['v5m'], glosses: ['to guess', 'to predict'] }] }],
  [2, { id: 2, kanji: ['水'], readings: ['みず'], priority: [], senses: [{ pos: ['n'], glosses: ['water'] }] }],
]);

beforeEach(async () => {
  db = await openSrsDB(`test-views-${Math.random()}`);
  failNext = null;
  examplesResult = { ok: false, reason: 'no-api-key' };
  runtime.listeners.length = 0;
  const maybeFail = <T>(name: string, run: () => Promise<T>): Promise<T> => {
    if (failNext === name) {
      failNext = null;
      return Promise.reject(new Error(`${name} failed`));
    }
    return run();
  };
  registerMessageHandlers({
    lookup: async () => null,
    addToAnki: async () => ({ ok: false, reason: 'unreachable' }),
    getDictionaryCount: async () => 0,
    addToSrs: async (card, groupId) => addCardIfNew(db, card, groupId),
    getDueSrsCount: async () => countDueCards(db),
    getDueSrsCards: async (limit) => maybeFail('getDueSrsCards', () => getDueCards(db, limit)),
    reviewSrsCard: async (cardId, quality) => maybeFail('reviewSrsCard', () => reviewCardById(db, cardId, quality)),
    getAllSrsCards: async () => maybeFail('getAllSrsCards', () => getAllCards(db)),
    deleteSrsCard: async (cardId) => maybeFail('deleteSrsCard', () => deleteCard(db, cardId)),
    getRandomGlosses: async (count) => ['to swim', 'blue', 'mountain', 'to sleep'].slice(0, count),
    srsGroups: async (operation) => maybeFail('srsGroups', () => runGroupOperation(db, operation)),
    generateExamples: async () => examplesResult,
    getKanji: async (text) => [...new Set(text)].flatMap((char) => (char === '読' ? [{ literal: '読', on: ['ドク', 'トク'], kun: ['よ.む'], meanings: ['read'], strokes: 14, grade: 2 }] : [])),
    getExamples: async (entryId, limit) => (EXAMPLES.get(entryId) ?? []).slice(0, limit),
    getEntry: async (entryId) => maybeFail('getEntry', async () => ENTRIES.get(entryId) ?? null),
    exportSrsData: async () => exportSrsData(db),
    importSrsData: async (data) => importSrsData(db, data),
  });
  document.body.innerHTML = '<div id="content"></div>';
});

const content = () => document.querySelector<HTMLDivElement>('#content')!;
const rows = () => [...content().querySelectorAll<HTMLLIElement>('.word-row')];

async function addWord(entryId: number, headword: string, glosses: string, groupId: number | null = null) {
  return addCardIfNew(db, createCard(entryId, headword, headword, glosses, NOW - 1000), groupId);
}

async function newGroup(name: string) {
  const result = await createGroup(db, name, NOW);
  if (!result.ok) throw new Error(result.reason);
  return result.group;
}

function choose(select: HTMLSelectElement, value: string) {
  select.value = value;
  select.dispatchEvent(new Event('change'));
}

describe('My words', () => {
  it('says so when the list is empty', async () => {
    await showWordList(always, vi.fn());
    expect(content().textContent).toContain('Your list is empty');
  });

  it('says so when the list can’t be loaded', async () => {
    failNext = 'getAllSrsCards';
    await showWordList(always, vi.fn());
    expect(content().textContent).toContain('Couldn’t load your word list');
  });

  it('lists words with their groups, and adds a word to another group', async () => {
    const verbs = await newGroup('Verbs');
    const food = await newGroup('Food');
    await addWord(1, '読む', 'to read', verbs.id);
    const onCount = vi.fn();
    await showWordList(always, onCount);

    expect(onCount).toHaveBeenLastCalledWith(1);
    expect(rows()).toHaveLength(1);
    expect(content().querySelector('.word-headword')!.getAttribute('lang')).toBe('ja');
    expect([...content().querySelectorAll('.group-chip')].map((c) => c.textContent)).toEqual(['Verbs']);
    const select = content().querySelector<HTMLSelectElement>('.add-to-group')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['+ Group', 'Food']); // not the group it's already in

    choose(select, String(food.id));
    await vi.waitFor(() => expect(content().querySelectorAll('.group-chip')).toHaveLength(2));
    expect((await getGroupCards(db, food.id))!.map((c) => c.headword)).toEqual(['読む']);
    expect(content().querySelector('.add-to-group')).toBeNull(); // in every group now
  });

  it('deletes a word only on the second click', async () => {
    await addWord(1, '読む', 'to read');
    await addWord(2, '水', 'water');
    const onCount = vi.fn();
    await showWordList(always, onCount);
    const button = rows()[0]!.querySelector<HTMLButtonElement>('[data-action="delete"]')!;

    button.click();
    expect(button.textContent).toBe('Delete?');
    expect(await getAllCards(db)).toHaveLength(2);
    button.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    expect(await getAllCards(db)).toHaveLength(1);
    expect(onCount).toHaveBeenLastCalledWith(1);
  });

  it('shows an error and keeps the word when deleting fails', async () => {
    await addWord(1, '読む', 'to read');
    await showWordList(always, vi.fn());
    const button = content().querySelector<HTMLButtonElement>('[data-action="delete"]')!;
    button.click();
    failNext = 'deleteSrsCard';
    button.click();
    await vi.waitFor(() => expect(content().textContent).toContain('Couldn’t delete “読む”'));
    expect(rows()).toHaveLength(1);
    expect(button.disabled).toBe(false);
  });

  it('draws nothing if the user already moved to another tab', async () => {
    await addWord(1, '読む', 'to read');
    await showWordList(() => false, vi.fn());
    expect(content().innerHTML).toBe('');
  });
});

describe('Groups', () => {
  async function submit(name: string) {
    const input = content().querySelector<HTMLInputElement>('.group-name-input')!;
    input.value = name;
    content().querySelector<HTMLFormElement>('.group-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  it('creates a group with the user’s own name, and explains why a name is refused', async () => {
    await showGroups(always);
    expect(content().textContent).toContain('No groups yet');
    expect(content().querySelector('label[for="group-name"]')!.textContent).toBe('New group name');

    await submit('JLPT N5');
    await vi.waitFor(() => expect(content().querySelectorAll('.group-row')).toHaveLength(1));
    expect(content().querySelector('.group-row .word-headword')!.textContent).toBe('JLPT N5');
    expect(content().querySelector('.group-count')!.textContent).toBe('0 words');

    await submit('jlpt n5');
    await vi.waitFor(() => expect(content().querySelector('.form-error')!.textContent).toBe('You already have a group with that name.'));
    expect(content().querySelector<HTMLInputElement>('.group-name-input')!.value).toBe('jlpt n5'); // kept for editing

    await submit('   ');
    await vi.waitFor(() => expect(content().querySelector('.form-error')!.textContent).toBe('Give the group a name.'));
    expect(await getGroups(db)).toHaveLength(1);
  });

  it('shows an error if creating fails', async () => {
    await showGroups(always);
    failNext = 'srsGroups';
    await submit('Verbs');
    await vi.waitFor(() => expect(content().querySelector('.form-error')!.textContent).toContain('Couldn’t create the group'));
  });

  it('deletes a group on the second click and keeps its words', async () => {
    const verbs = await newGroup('Verbs');
    await addWord(1, '読む', 'to read', verbs.id);
    await showGroups(always);
    const button = content().querySelector<HTMLButtonElement>('[data-action="delete-group"]')!;
    button.click();
    expect(button.textContent).toBe('Delete group?');
    button.click();
    await vi.waitFor(() => expect(content().querySelectorAll('.group-row')).toHaveLength(0));
    expect(await getGroups(db)).toEqual([]);
    expect((await getAllCards(db))[0]!.groupIds).toEqual([]);
  });

  it('says so when the groups can’t be loaded', async () => {
    failNext = 'srsGroups';
    await showGroups(always);
    expect(content().textContent).toContain('Couldn’t load your groups');
  });
});

describe('One group', () => {
  it('lists its words; "Remove from group" keeps the word, "Delete" removes it everywhere', async () => {
    const verbs = await newGroup('Verbs');
    await addWord(1, '読む', 'to read', verbs.id);
    await addWord(2, '食べる', 'to eat', verbs.id);
    const onWordsChanged = vi.fn();
    await showGroup(always, verbs.id, onWordsChanged);

    expect(content().querySelector('.group-title')!.textContent).toBe('Verbs');
    expect(content().querySelector<HTMLAnchorElement>('a[href="#practice/' + verbs.id + '"]')).not.toBeNull();
    expect(rows()).toHaveLength(2);

    rows()[0]!.querySelector<HTMLButtonElement>('[data-action="remove"]')!.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    expect(await getAllCards(db)).toHaveLength(2); // still saved

    const del = rows()[0]!.querySelector<HTMLButtonElement>('[data-action="delete"]')!;
    del.click();
    expect(del.textContent).toBe('Delete everywhere?');
    del.click();
    await vi.waitFor(() => expect(rows()).toHaveLength(0));
    expect(await getAllCards(db)).toHaveLength(1);
    expect(onWordsChanged).toHaveBeenCalledTimes(1);
    expect(content().textContent).toContain('No words in this group yet');
  });

  it('says so for a group that no longer exists', async () => {
    await showGroup(always, 999, vi.fn());
    expect(content().textContent).toContain('This group doesn’t exist any more.');
  });
});

describe('Practice', () => {
  it('practices only the chosen group, and names it', async () => {
    const verbs = await newGroup('Verbs');
    await addWord(1, '読む', 'to read', verbs.id);
    await addWord(2, '水', 'water');
    await showPractice(always, verbs.id);

    expect(content().querySelector('.headword')!.textContent).toContain('読む');
    expect(content().querySelector('.progress')!.textContent).toContain('group “Verbs”');
    expect(content().querySelectorAll('.choice-btn').length).toBeGreaterThan(1);
  });

  it('says so for an empty group, or one that was deleted', async () => {
    const empty = await newGroup('Empty');
    await showPractice(always, empty.id);
    expect(content().textContent).toContain('“Empty” has no words yet.');
    await showPractice(always, 999);
    expect(content().textContent).toContain('This group doesn’t exist any more.');
  });

  it('runs a round over every word, and offers another round at the end', async () => {
    await addWord(1, '読む', 'to read');
    await showPractice(always);
    const right = [...content().querySelectorAll<HTMLButtonElement>('.choice-btn')].find((b) => b.textContent!.includes('to read'))!;
    right.click();
    expect(right.classList.contains('correct')).toBe(true);
    content().querySelector<HTMLButtonElement>('#next')!.click();
    expect(content().textContent).toContain('Round complete');
    content().querySelector<HTMLButtonElement>('#again-round')!.click();
    expect(content().querySelector('.headword')!.textContent).toContain('読む');
  });
});

describe('Scheduled review', () => {
  it('says when nothing is due', async () => {
    await showDueReview(always);
    expect(content().textContent).toContain('All done for today');
  });

  it('a wrong answer shows the right one, and the word comes back in the same session', async () => {
    await addWord(1, '読む', 'to read');
    await showDueReview(always);
    const buttons = [...content().querySelectorAll<HTMLButtonElement>('.choice-btn')];
    const wrong = buttons.find((b) => !b.textContent!.includes('to read'))!;
    wrong.click();
    expect(wrong.classList.contains('wrong')).toBe(true);
    expect(buttons.find((b) => b.textContent!.includes('to read'))!.classList.contains('correct')).toBe(true);
    expect(content().querySelector<HTMLElement>('.quiz-reading')!.hidden).toBe(false);

    content().querySelector<HTMLButtonElement>('#next')!.click();
    await vi.waitFor(() => expect(content().querySelector('.progress')!.textContent).toBe('1 left'));
    expect((await getAllCards(db))[0]!.repetitions).toBe(0);
  });

  it('a right answer, chosen with a number key, is saved as "good"', async () => {
    await addWord(1, '読む', 'to read');
    await showDueReview(always);
    const index = [...content().querySelectorAll<HTMLButtonElement>('.choice-btn')].findIndex((b) => b.textContent!.includes('to read'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: String(index + 1) }));
    expect(content().querySelector('.quiz-prompt')!.textContent).toBe('Correct!');
    content().querySelector<HTMLButtonElement>('#next')!.click();
    await vi.waitFor(() => expect(content().textContent).toContain('All done for today'));
    expect((await getAllCards(db))[0]!.repetitions).toBe(1);
  });

  it('asks the same word again if saving the answer fails', async () => {
    await addWord(1, '読む', 'to read');
    await showDueReview(always);
    content().querySelector<HTMLButtonElement>('.choice-btn')!.click();
    failNext = 'reviewSrsCard';
    content().querySelector<HTMLButtonElement>('#next')!.click();
    await vi.waitFor(() => expect(content().textContent).toContain('Couldn’t save your answer'));
    expect(content().querySelector('.headword')!.textContent).toContain('読む');
  });
});

describe('One word in depth', () => {
  it('links each word in My words to its page', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showWordList(always, vi.fn());
    expect(content().querySelector('.word-link')!.getAttribute('href')).toBe(`#word/${card.id}`);
  });

  it('shows the grammar in plain words, every meaning, and the forms', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showWord(always, card.id);
    const grammar = [...content().querySelectorAll('.grammar-list dd')].map((dd) => dd.textContent);
    expect(grammar[0]).toBe('Verb');
    expect(grammar[1]).toMatch(/^Group 1 \(godan\)/);
    expect(grammar[2]).toMatch(/^Transitive/);
    expect([...content().querySelectorAll('.sense-glosses')].map((g) => g.textContent)).toEqual(['to read', 'to guess; to predict']);
    expect(content().querySelector('.pos-chip')!.textContent).toBe('godan verb (む)');
    expect([...content().querySelectorAll('.sense-list li')].map((li) => li.querySelectorAll('.pos-chip').length)).toEqual([2, 1]); // v5m+vt, then v5m alone
    const forms = [...content().querySelectorAll('.forms-table tr')].map((tr) => [...tr.querySelectorAll('th, td span')].map((cell) => cell.textContent).join(' '));
    expect(forms).toContain('Polite (ます) 読みます よみます');
    expect(forms).toContain('Negative (ない) 読まない よまない');
  });

  it('shows each kanji with its on and kun readings right under the word, the one it uses highlighted', async () => {
    const card = await addCardIfNew(db, createCard(1, '読む', 'よむ', 'to read', NOW - 1000));
    await showWord(always, card.id);
    const section = content().querySelector('.word-detail-head + .detail-section')!;
    expect(section.querySelector('h2')!.textContent).toBe('Kanji');
    expect(section.querySelector('.kanji-char')!.textContent).toBe('読');
    expect([...section.querySelectorAll('.kanji-label')].map((l) => l.textContent)).toEqual(['ON', 'KUN']);
    expect(section.querySelector('.kanji-reading.used')!.textContent).toBe('よむ');
  });

  it('has no kanji section for a word without kanji data', async () => {
    const card = await addWord(2, '水', 'water');
    await showWord(always, card.id);
    expect(content().querySelector('#kanji-title')).toBeNull();
  });

  it('has no forms table for a noun', async () => {
    const card = await addWord(2, '水', 'water');
    await showWord(always, card.id);
    expect(content().querySelector('.grammar-list dd')!.textContent).toBe('Noun');
    expect(content().querySelector('.forms-table')).toBeNull();
  });

  it('still shows the saved word when the dictionary can’t give details', async () => {
    const card = await addWord(99, '猫', 'cat');
    await showWord(always, card.id);
    expect(content().textContent).toContain('Grammar details aren’t available');
    expect(content().querySelector('.glosses')!.textContent).toBe('cat');
  });

  it('says so for a word that was deleted, or when words can’t be loaded', async () => {
    await showWord(always, 12345);
    expect(content().textContent).toContain('isn’t in your list any more');
    failNext = 'getAllSrsCards';
    await showWord(always, 1);
    expect(content().textContent).toContain('Couldn’t load this word');
  });

  it('shows the word’s Tatoeba sentences with the word marked, their meaning, a source link and the licence', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showWord(always, card.id);
    const items = [...content().querySelectorAll('.tatoeba-example')];
    expect(items).toHaveLength(2);
    expect(items[0]!.querySelector('mark')!.textContent).toBe('読みました');
    expect(items[0]!.querySelector('.example-ja')!.textContent).toBe('本を読みました。');
    expect(items[0]!.querySelector('.example-en')!.textContent).toBe('I read a book.');
    expect(items[1]!.querySelector('.example-sense')!.textContent).toBe('meaning 2: to guess');
    expect(items[0]!.querySelector('a')!.getAttribute('href')).toBe('https://tatoeba.org/en/sentences/show/111');
    expect(content().querySelector('.detail-section:last-child')!.textContent).toContain('CC BY 2.0 FR');
  });

  it('says when Tatoeba has nothing for the word, and still offers Claude', async () => {
    const card = await addWord(2, '水', 'water');
    await showWord(always, card.id);
    expect(content().textContent).toContain('Tatoeba has no example sentences for this word yet');
    expect(content().querySelector('#examples-btn')).not.toBeNull();
  });

  it('asks Claude for examples on request, and explains a missing API key', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showWord(always, card.id);
    const button = content().querySelector<HTMLButtonElement>('#examples-btn')!;
    button.click();
    await vi.waitFor(() => expect(content().querySelector('#examples-error')!.textContent).toContain('API key'));

    examplesResult = { ok: true, sentences: ['本を読む。', '新聞を読みます。'] };
    button.click();
    await vi.waitFor(() => expect(content().querySelectorAll('.example-list li')).toHaveLength(2));
    expect(content().querySelector('#examples-error')!.textContent).toBe('');
    expect(button.textContent).toBe('Ask Claude for more');
  });

  it('draws nothing if the user already moved on', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showWord(() => false, card.id);
    expect(content().innerHTML).toBe('');
  });

  it('the quiz reveals what kind of word it is with the answer, linking to its page in a new tab', async () => {
    const card = await addWord(1, '読む', 'to read');
    await showDueReview(always);
    const line = content().querySelector<HTMLElement>('.quiz-grammar')!;
    expect(line.hidden).toBe(true);
    await vi.waitFor(() => expect(line.textContent).toContain('Verb · Group 1 (godan)'));
    content().querySelector<HTMLButtonElement>('.choice-btn')!.click();
    expect(line.hidden).toBe(false);
    const link = line.querySelector('a')!;
    expect(link.getAttribute('href')).toBe(`#word/${card.id}`);
    expect(link.target).toBe('_blank');
  });
});
