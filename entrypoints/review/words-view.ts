import { requestAllSrsCards, requestDeleteSrsCard, requestSrsGroups } from '@/utils/messaging.ts';
import type { GroupWithCount } from '@/utils/srs/groups.ts';
import type { SrsCard } from '@/utils/srs/types.ts';
import { pluralWords } from './practice-view.ts';
import { bindSpeak, confirmSecondClick, contentRoot, escapeHtml, loadErrorHtml, renderErrorBanner, wordMainHtml } from './view-utils.ts';

/** The user's groups, or an empty list if they couldn't be loaded - the word list still works without them. */
export async function loadGroupsOrEmpty(): Promise<GroupWithCount[]> {
  try {
    return await requestSrsGroups({ op: 'list' });
  } catch (error) {
    console.error('Loading word groups failed:', error);
    return [];
  }
}

function groupChipsHtml(card: SrsCard, groups: readonly GroupWithCount[]): string {
  const chips = groups
    .filter((group) => card.groupIds?.includes(group.id))
    .map((group) => `<a class="group-chip" href="#group/${group.id}">${escapeHtml(group.name)}</a>`);
  return chips.length > 0 ? `<div class="group-chips">${chips.join('')}</div>` : '';
}

function addToGroupSelectHtml(card: SrsCard, groups: readonly GroupWithCount[]): string {
  const available = groups.filter((group) => !card.groupIds?.includes(group.id));
  if (available.length === 0) return '';
  return `
    <select class="add-to-group" data-action="add-to-group" title="Add to a group">
      <option value="">+ Group</option>
      ${available.map((group) => `<option value="${group.id}">${escapeHtml(group.name)}</option>`).join('')}
    </select>`;
}

/** "My words": every added word, kept until the user deletes it. */
export async function showWordList(isCurrent: () => boolean, onCountChange: (count: number) => void): Promise<void> {
  const [loaded, groups] = await Promise.all([requestAllSrsCards(), loadGroupsOrEmpty()]);
  if (!isCurrent()) return;
  if (loaded === null) {
    contentRoot().innerHTML = loadErrorHtml('your word list');
    return;
  }
  let cards: SrsCard[] = loaded;

  function render(): void {
    onCountChange(cards.length);
    const content = contentRoot();
    if (cards.length === 0) {
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">Your list is empty. Hover over a word on any page and press “+ SRS” to add it.</div>
        </div>
      `;
      return;
    }
    content.innerHTML = `
      <div class="list-header">
        <span class="progress">${cards.length} ${pluralWords(cards.length)}</span>
        <a class="reveal-btn" href="#practice">Practice all</a>
      </div>
      <ul class="word-list">
        ${cards
          .map(
            (card) => `
          <li class="word-row" data-id="${card.id}">
            ${wordMainHtml(card, groupChipsHtml(card, groups))}
            ${addToGroupSelectHtml(card, groups)}
            <button type="button" class="speak-btn" data-speak title="Listen" aria-label="Listen">\u{1F50A}</button>
            <button type="button" class="delete-btn" data-action="delete">Delete</button>
          </li>`,
          )
          .join('')}
      </ul>
    `;
    for (const row of content.querySelectorAll<HTMLLIElement>('.word-row')) {
      const card = cards.find((c) => c.id === Number(row.dataset.id))!;
      bindSpeak(row, card);
      const deleteButton = row.querySelector<HTMLButtonElement>('[data-action="delete"]')!;
      deleteButton.addEventListener('click', () => void onDelete(card, deleteButton));
      const select = row.querySelector<HTMLSelectElement>('[data-action="add-to-group"]');
      select?.addEventListener('change', () => void onAddToGroup(card, select));
    }
  }

  async function onAddToGroup(card: SrsCard, select: HTMLSelectElement): Promise<void> {
    const groupId = Number(select.value);
    if (!groupId) return;
    select.disabled = true;
    let added = false;
    try {
      added = await requestSrsGroups({ op: 'addCard', cardId: card.id, groupId });
    } catch (error) {
      console.error('Adding a word to a group failed:', error);
    }
    if (!isCurrent()) return;
    if (!added) {
      render();
      renderErrorBanner(`Couldn’t add “${card.headword}” to the group — please try again.`);
      return;
    }
    cards = cards.map((c) => (c.id === card.id ? { ...c, groupIds: [...(c.groupIds ?? []), groupId] } : c));
    render();
  }

  // Two clicks: a word and its review history can't be brought back once it's gone.
  async function onDelete(card: SrsCard, button: HTMLButtonElement): Promise<void> {
    if (!confirmSecondClick(button, 'Delete?')) return;
    button.disabled = true;
    const deleted = await requestDeleteSrsCard(card.id);
    if (!isCurrent()) return;
    if (!deleted) {
      button.disabled = false;
      renderErrorBanner(`Couldn’t delete “${card.headword}” — please try again.`);
      return;
    }
    cards = cards.filter((c) => c.id !== card.id);
    render();
  }

  render();
}
