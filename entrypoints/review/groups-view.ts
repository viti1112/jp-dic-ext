import { requestDeleteSrsCard, requestSrsGroups } from '@/utils/messaging.ts';
import { MAX_GROUP_NAME_LENGTH, type CreateGroupResult, type GroupWithCount } from '@/utils/srs/groups.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { pluralWords } from './practice-view.ts';
import { bindSpeak, confirmSecondClick, contentRoot, escapeHtml, loadErrorHtml, renderErrorBanner, wordMainHtml } from './view-utils.ts';

const CREATE_ERRORS: Record<Extract<CreateGroupResult, { ok: false }>['reason'], string> = {
  empty: 'Give the group a name.',
  'too-long': `Keep the name to ${MAX_GROUP_NAME_LENGTH} characters or fewer.`,
  duplicate: 'You already have a group with that name.',
};

/** "Groups": the user's own named groups of words - create, open, delete. */
export async function showGroups(isCurrent: () => boolean): Promise<void> {
  let groups: GroupWithCount[];
  try {
    groups = await requestSrsGroups({ op: 'list' });
  } catch (error) {
    console.error('Loading word groups failed:', error);
    if (isCurrent()) contentRoot().innerHTML = loadErrorHtml('your groups');
    return;
  }
  if (!isCurrent()) return;

  function render(errorText = '', draftName = ''): void {
    const content = contentRoot();
    content.innerHTML = `
      <form class="group-form" novalidate>
        <label class="visually-hidden" for="group-name">New group name</label>
        <input type="text" id="group-name" name="name" class="group-name-input" aria-describedby="group-form-error" placeholder="New group name, e.g. JLPT N5"
          maxlength="${MAX_GROUP_NAME_LENGTH}" autocomplete="off" value="${escapeHtml(draftName)}" />
        <button type="submit" class="reveal-btn">Create group</button>
      </form>
      <div class="form-error" id="group-form-error" role="alert">${escapeHtml(errorText)}</div>
      ${
        groups.length === 0
          ? `<div class="card"><div class="empty-state">No groups yet. Create one above, then pick it when you add a word with “+ SRS”, or from My words.</div></div>`
          : `<ul class="word-list group-list">
              ${groups
                .map(
                  (group) => `
                <li class="word-row group-row" data-id="${group.id}">
                  <a class="group-link" href="#group/${group.id}">
                    <span class="word-headword">${escapeHtml(group.name)}</span>
                    <span class="group-count">${group.wordCount} ${pluralWords(group.wordCount)}</span>
                  </a>
                  <button type="button" class="delete-btn" data-action="delete-group" title="Delete the group; its words stay in My words">Delete group</button>
                </li>`,
                )
                .join('')}
            </ul>`
      }
    `;
    const form = content.querySelector<HTMLFormElement>('.group-form')!;
    const input = form.querySelector<HTMLInputElement>('input')!;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void onCreate(input.value, form);
    });
    for (const row of content.querySelectorAll<HTMLLIElement>('.group-row')) {
      const group = groups.find((g) => g.id === Number(row.dataset.id))!;
      const button = row.querySelector<HTMLButtonElement>('[data-action="delete-group"]')!;
      button.addEventListener('click', () => void onDeleteGroup(group, button));
    }
  }

  async function onCreate(name: string, form: HTMLFormElement): Promise<void> {
    const submit = form.querySelector<HTMLButtonElement>('button')!;
    submit.disabled = true;
    let result: CreateGroupResult;
    try {
      result = await requestSrsGroups({ op: 'create', name });
    } catch (error) {
      console.error('Creating a word group failed:', error);
      if (isCurrent()) render('Couldn’t create the group — please try again.', name);
      return;
    }
    if (!isCurrent()) return;
    if (!result.ok) {
      render(CREATE_ERRORS[result.reason], name);
      contentRoot().querySelector<HTMLInputElement>('.group-name-input')?.focus();
      return;
    }
    groups = [...groups, { ...result.group, wordCount: 0 }];
    render();
  }

  async function onDeleteGroup(group: GroupWithCount, button: HTMLButtonElement): Promise<void> {
    if (!confirmSecondClick(button, 'Delete group?')) return;
    button.disabled = true;
    let deleted = false;
    try {
      deleted = await requestSrsGroups({ op: 'delete', groupId: group.id });
    } catch (error) {
      console.error('Deleting a word group failed:', error);
    }
    if (!isCurrent()) return;
    if (!deleted) {
      button.disabled = false;
      renderErrorBanner(`Couldn’t delete “${group.name}” — please try again.`);
      return;
    }
    groups = groups.filter((g) => g.id !== group.id);
    render();
  }

  render();
}

/** One group: its words, each removable from the group or deletable entirely. */
export async function showGroup(isCurrent: () => boolean, groupId: number, onWordsChanged: () => void): Promise<void> {
  let loaded: [GroupWithCount[], SrsCard[] | null];
  try {
    loaded = await Promise.all([requestSrsGroups({ op: 'list' }), requestSrsGroups({ op: 'cards', groupId })]);
  } catch (error) {
    console.error('Loading a word group failed:', error);
    if (isCurrent()) contentRoot().innerHTML = loadErrorHtml('this group');
    return;
  }
  if (!isCurrent()) return;
  const [groups, groupCards] = loaded;
  const group = groups.find((g) => g.id === groupId);
  if (!group || groupCards === null) {
    contentRoot().innerHTML = `
      <div class="card">
        <div class="empty-state">This group doesn’t exist any more.</div>
        <a class="secondary-btn" href="#groups">Back to groups</a>
      </div>`;
    return;
  }
  let cards: SrsCard[] = groupCards;

  function render(): void {
    const content = contentRoot();
    content.innerHTML = `
      <div class="group-header">
        <a class="back-link" href="#groups">← Groups</a>
        <h1 class="group-title">${escapeHtml(group!.name)}</h1>
      </div>
      <div class="list-header">
        <span class="progress">${cards.length} ${pluralWords(cards.length)}</span>
        ${cards.length > 0 ? `<a class="reveal-btn" href="#practice/${groupId}">Practice this group</a>` : ''}
      </div>
      ${
        cards.length === 0
          ? `<div class="card"><div class="empty-state">No words in this group yet. Choose it in the “+ SRS” popup when you add a word, or use “+ Group” in My words.</div></div>`
          : `<ul class="word-list">
              ${cards
                .map(
                  (card) => `
                <li class="word-row" data-id="${card.id}">
                  ${wordMainHtml(card)}
                  <button type="button" class="speak-btn" data-speak title="Listen" aria-label="Listen">\u{1F50A}</button>
                  <button type="button" class="secondary-btn remove-btn" data-action="remove" title="Take the word out of this group; it stays in My words">Remove from group</button>
                  <button type="button" class="delete-btn" data-action="delete" title="Delete the word everywhere">Delete</button>
                </li>`,
                )
                .join('')}
            </ul>`
      }
    `;
    for (const row of content.querySelectorAll<HTMLLIElement>('.word-row')) {
      const card = cards.find((c) => c.id === Number(row.dataset.id))!;
      bindSpeak(row, card);
      const removeButton = row.querySelector<HTMLButtonElement>('[data-action="remove"]')!;
      removeButton.addEventListener('click', () => void onRemove(card, removeButton));
      const deleteButton = row.querySelector<HTMLButtonElement>('[data-action="delete"]')!;
      deleteButton.addEventListener('click', () => void onDelete(card, deleteButton));
    }
  }

  async function onRemove(card: SrsCard, button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    let removed = false;
    try {
      removed = await requestSrsGroups({ op: 'removeCard', cardId: card.id, groupId });
    } catch (error) {
      console.error('Removing a word from a group failed:', error);
    }
    if (!isCurrent()) return;
    if (!removed) {
      button.disabled = false;
      renderErrorBanner(`Couldn’t remove “${card.headword}” from the group — please try again.`);
      return;
    }
    cards = cards.filter((c) => c.id !== card.id);
    render();
  }

  // Deleting removes the word from My words and every group, so it takes two clicks.
  async function onDelete(card: SrsCard, button: HTMLButtonElement): Promise<void> {
    if (!confirmSecondClick(button, 'Delete everywhere?')) return;
    button.disabled = true;
    const deleted = await requestDeleteSrsCard(card.id);
    if (!isCurrent()) return;
    if (!deleted) {
      button.disabled = false;
      renderErrorBanner(`Couldn’t delete “${card.headword}” — please try again.`);
      return;
    }
    cards = cards.filter((c) => c.id !== card.id);
    onWordsChanged();
    render();
  }

  render();
}
