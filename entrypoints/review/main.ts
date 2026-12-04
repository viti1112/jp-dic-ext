import './style.css';
import { requestAllSrsCards } from '@/utils/messaging.ts';
import { showDueReview } from './due-view.ts';
import { showPractice } from './practice-view.ts';
import { clearQuizKeys } from './quiz-card.ts';
import { showWordList } from './words-view.ts';

type Route = 'due' | 'words' | 'practice';

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <div class="page">
    <div class="brand"><span class="brand-icon">字</span>KanjiFlow</div>
    <nav class="tabs">
      <a href="#" data-route="due">Review</a>
      <a href="#words" data-route="words">My words <span class="tab-count" id="words-count"></span></a>
      <a href="#practice" data-route="practice">Practice</a>
    </nav>
    <div id="content"></div>
  </div>
`;

const wordsCount = document.querySelector<HTMLSpanElement>('#words-count')!;
function setWordsCount(count: number): void {
  wordsCount.textContent = count > 0 ? String(count) : '';
}

function currentRoute(): Route {
  const hash = location.hash.replace('#', '');
  return hash === 'words' || hash === 'practice' ? hash : 'due';
}

// Each navigation gets a token; a view whose async load finishes after the
// user already moved to another tab checks it and doesn't draw over it.
let navigation = 0;

function show(): void {
  const route = currentRoute();
  const token = ++navigation;
  const isCurrent = () => token === navigation;
  for (const tab of document.querySelectorAll<HTMLAnchorElement>('.tabs a')) {
    tab.classList.toggle('active', tab.dataset.route === route);
  }
  clearQuizKeys();
  document.querySelector<HTMLDivElement>('#content')!.innerHTML = '';
  if (route === 'words') void showWordList(isCurrent, setWordsCount);
  else if (route === 'practice') void showPractice(isCurrent);
  else void showDueReview(isCurrent);
}

window.addEventListener('hashchange', show);
show();
void requestAllSrsCards().then((cards) => setWordsCount(cards?.length ?? 0));
