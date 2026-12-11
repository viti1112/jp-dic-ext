import './style.css';
import './pro.css';
import { requestAllSrsCards } from '@/utils/messaging.ts';
import { getSubscriptionStatus, onSubscriptionChanged } from '@/utils/subscription.ts';
import { showCourses } from './courses-view.ts';
import { showDueReview } from './due-view.ts';
import { showGroup, showGroups } from './groups-view.ts';
import { showPractice } from './practice-view.ts';
import { showPro } from './pro-view.ts';
import { clearQuizKeys } from './quiz-card.ts';
import { parseRoute, tabFor } from './route.ts';
import { showWord } from './word-view.ts';
import { showWordList } from './words-view.ts';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="page">
    <div class="brand"><span class="brand-icon">字</span>KanjiFlow <a class="plan-pill" id="plan-pill" href="#pro">Go Pro</a></div>
    <nav class="tabs" aria-label="Sections">
      <a href="#" data-route="due">Review</a>
      <a href="#words" data-route="words">My words <span class="tab-count" id="words-count"></span></a>
      <a href="#groups" data-route="groups">Groups</a>
      <a href="#courses" data-route="courses">Courses</a>
      <a href="#practice" data-route="practice">Practice</a>
    </nav>
    <div id="content"></div>
  </div>
`;

const planPill = document.querySelector<HTMLAnchorElement>('#plan-pill')!;
/** The header pill: "Go Pro" on Free, a "Pro" badge once subscribed. */
function refreshPlan(): void {
  void getSubscriptionStatus()
    .then((status) => {
      const pro = status.plan === 'pro';
      planPill.textContent = pro ? 'Pro' : 'Go Pro';
      planPill.classList.toggle('is-pro', pro);
    })
    .catch((error: unknown) => console.error('Reading the plan failed:', error));
}

const wordsCount = document.querySelector<HTMLSpanElement>('#words-count')!;
function setWordsCount(count: number): void {
  wordsCount.textContent = count > 0 ? String(count) : '';
}

function refreshWordsCount(): void {
  void requestAllSrsCards().then((cards) => setWordsCount(cards?.length ?? 0));
}

// Each navigation gets a token; a view whose async load finishes after the
// user already moved to another tab checks it and doesn't draw over it.
let navigation = 0;

function show(): void {
  const route = parseRoute(location.hash);
  const token = ++navigation;
  const isCurrent = () => token === navigation;
  for (const tab of document.querySelectorAll<HTMLAnchorElement>('.tabs a')) {
    const active = tab.dataset.route === tabFor(route);
    tab.classList.toggle('active', active);
    if (active) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  clearQuizKeys();
  document.querySelector('.page')!.classList.toggle('is-wide', route.name === 'pro' || route.name === 'courses');
  document.querySelector<HTMLDivElement>('#content')!.innerHTML = '';
  switch (route.name) {
    case 'words':
      void showWordList(isCurrent, setWordsCount);
      break;
    case 'courses':
      void showCourses(isCurrent, refreshWordsCount);
      break;
    case 'pro':
      void showPro(isCurrent, refreshPlan);
      break;
    case 'groups':
      void showGroups(isCurrent);
      break;
    case 'group':
      void showGroup(isCurrent, route.groupId, refreshWordsCount);
      break;
    case 'word':
      void showWord(isCurrent, route.cardId);
      break;
    case 'practice':
      void showPractice(isCurrent, route.groupId);
      break;
    default:
      void showDueReview(isCurrent);
  }
}

window.addEventListener('hashchange', show);
show();
refreshWordsCount();
refreshPlan();
onSubscriptionChanged(refreshPlan);
