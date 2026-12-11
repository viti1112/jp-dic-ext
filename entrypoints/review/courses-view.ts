import { addNextWords, BATCH_SIZES, courseProgress, FREE_BATCH_SIZE, type CourseDeps, type CourseProgress } from '@/utils/jlpt/course.ts';
import { JLPT_LEVEL_INFO, loadJlptFile, type JlptFile, type JlptLevel } from '@/utils/jlpt/levels.ts';
import { requestAddToSrs, requestAllSrsCards, requestEntry, requestSrsGroups } from '@/utils/messaging.ts';
import { isPro } from '@/utils/subscription.ts';
import { browser } from 'wxt/browser';
import { contentRoot, escapeHtml, loadErrorHtml } from './view-utils.ts';

const courseDeps: CourseDeps = {
  listGroups: () => requestSrsGroups({ op: 'list' }),
  createGroup: (name) => requestSrsGroups({ op: 'create', name }),
  allCards: () => requestAllSrsCards(),
  getEntry: (entryId) => requestEntry(entryId),
  addCard: (card, groupId) => requestAddToSrs(card, groupId),
};

let jlptFile: Promise<JlptFile> | null = null;
/** The bundled lists, fetched once per page; a failed load is retried next time. */
function jlptLists(): Promise<JlptFile> {
  jlptFile ??= loadJlptFile(browser.runtime.getURL('/jlpt/jlpt.json')).catch((error: unknown) => {
    jlptFile = null;
    throw error;
  });
  return jlptFile;
}

/** Load once more on the next call - for tests. */
export function resetJlptCache(): void {
  jlptFile = null;
}

const count = (n: number) => n.toLocaleString('en-US');

function percent(part: number, total: number): number {
  return total === 0 ? 0 : Math.round((part / total) * 100);
}

function batchSelectHtml(level: JlptLevel, pro: boolean): string {
  if (!pro) return '';
  return `
    <label class="visually-hidden" for="batch-${level}">Words to add</label>
    <select id="batch-${level}" class="batch-select" data-batch>
      ${BATCH_SIZES.map((size) => `<option value="${size}">${size} words</option>`).join('')}
    </select>`;
}

function courseActionsHtml(course: CourseProgress, locked: boolean, pro: boolean): string {
  if (locked) return `<a class="pro-cta unlock-btn" href="#pro">Unlock with Pro</a>`;
  const done = course.added >= course.total;
  return `
    <div class="course-actions">
      ${done ? `<span class="course-done">All ${count(course.total)} words added ✓</span>` : `${batchSelectHtml(course.level, pro)}<button type="button" class="reveal-btn" data-action="add">${course.added === 0 ? 'Start course' : 'Add words'}</button>`}
      ${course.groupId !== null && course.added > 0 ? `<a class="secondary-btn" href="#practice/${course.groupId}">Practice</a><a class="secondary-btn" href="#group/${course.groupId}">Words</a>` : ''}
    </div>`;
}

function courseCardHtml(course: CourseProgress, pro: boolean): string {
  const info = JLPT_LEVEL_INFO[course.level];
  const locked = info.pro && !pro;
  const addedPct = percent(course.added, course.total);
  const learnedPct = percent(course.learned, course.total);
  return `
    <li class="course-card${locked ? ' is-locked' : ''}" data-level="${course.level}">
      <div class="course-level" aria-hidden="true">${course.level.toUpperCase()}</div>
      <div class="course-body">
        <div class="course-title-row">
          <h2 class="course-title">${escapeHtml(info.name)}</h2>
          ${info.pro ? `<span class="pro-tag">${locked ? '🔒 Pro' : 'Pro'}</span>` : `<span class="free-tag">Free</span>`}
        </div>
        <p class="course-summary">${escapeHtml(info.summary)}</p>
        <div class="course-meter" role="img" aria-label="${course.learned} learned, ${course.added} added of ${course.total} words">
          <span class="meter-added" style="width:${addedPct}%"></span>
          <span class="meter-learned" style="width:${learnedPct}%"></span>
        </div>
        <div class="course-stats">
          <span><strong>${count(course.learned)}</strong> learned</span>
          <span><strong>${count(course.added)}</strong> added</span>
          <span><strong>${count(course.total)}</strong> words</span>
        </div>
        ${courseActionsHtml(course, locked, pro)}
        <div class="course-status" role="status"></div>
      </div>
    </li>`;
}

/** "Courses": ready-made JLPT N5-N1 word groups that fill the review a batch at a time. */
export async function showCourses(isCurrent: () => boolean, onWordsChanged: () => void): Promise<void> {
  let file: JlptFile;
  let courses: CourseProgress[];
  let pro: boolean;
  async function load(): Promise<void> {
    const [lists, groups, cards, plan] = await Promise.all([jlptLists(), requestSrsGroups({ op: 'list' }), requestAllSrsCards(), isPro()]);
    if (cards === null) throw new Error('Saved words are unavailable');
    file = lists;
    courses = courseProgress(lists, groups, cards);
    pro = plan;
  }
  try {
    await load();
  } catch (error) {
    console.error('Loading the JLPT courses failed:', error);
    if (isCurrent()) contentRoot().innerHTML = loadErrorHtml('the courses');
    return;
  }
  if (!isCurrent()) return;

  function render(): void {
    const content = contentRoot();
    content.innerHTML = `
      <header class="courses-header">
        <h1>JLPT courses</h1>
        <p>Pick a level and add its words to your review a few at a time${pro ? '' : ` (${FREE_BATCH_SIZE} per batch on Free)`}. Words you already saved just join the course.</p>
      </header>
      <ul class="course-list">${courses.map((course) => courseCardHtml(course, pro)).join('')}</ul>
      ${pro ? '' : `<div class="pro-callout"><div><strong>Unlock N4 – N1</strong><span>7,000+ more words and bigger batches with KanjiFlow Pro.</span></div><a class="pro-cta" href="#pro">See Pro</a></div>`}`;
    for (const card of content.querySelectorAll<HTMLLIElement>('.course-card')) {
      const button = card.querySelector<HTMLButtonElement>('[data-action="add"]');
      button?.addEventListener('click', () => void onAdd(card, button));
    }
  }

  async function onAdd(card: HTMLLIElement, button: HTMLButtonElement): Promise<void> {
    const level = card.dataset.level as JlptLevel;
    const count = Number(card.querySelector<HTMLSelectElement>('[data-batch]')?.value ?? FREE_BATCH_SIZE);
    const statusEl = card.querySelector<HTMLDivElement>('.course-status')!;
    button.disabled = true;
    statusEl.textContent = 'Adding words…';
    try {
      const result = await addNextWords(courseDeps, file, level, count, pro);
      if (!result.ok) throw new Error(`Adding course words failed: ${result.reason}`);
      await load();
      if (!isCurrent()) return;
      onWordsChanged();
      render();
      const added = `${result.added} word${result.added === 1 ? '' : 's'} added — they’re waiting in Review.`;
      contentRoot().querySelector<HTMLDivElement>(`.course-card[data-level="${level}"] .course-status`)!.textContent = added;
    } catch (error) {
      console.error('Adding JLPT words failed:', error);
      if (!isCurrent()) return;
      button.disabled = false;
      statusEl.textContent = 'Couldn’t add the words — please try again.';
    }
  }

  render();
}
