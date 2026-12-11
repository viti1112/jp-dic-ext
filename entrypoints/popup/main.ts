import './style.css';
import { pingAnkiConnect } from '@/utils/anki.ts';
import { getAnkiLog } from '@/utils/anki-log.ts';
import { requestDictionaryCount, requestDueSrsCount } from '@/utils/messaging.ts';
import type { ReviewBackend } from '@/utils/settings.ts';
import { getSettings, onSettingsChanged } from '@/utils/settings.ts';
import { browser } from 'wxt/browser';

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <div class="panel">
    <header class="panel-header">
      <span class="brand-icon">字</span>
      <div class="brand-text">
        <span class="brand-name">KanjiFlow</span>
        <span class="brand-sub">Contextual Japanese Inspector</span>
      </div>
      <button type="button" class="icon-btn" id="open-options" title="Settings" aria-label="Settings"><span aria-hidden="true">⚙</span></button>
    </header>

    <p class="loading-note" id="dict-loading" hidden>Loading the dictionary… This only happens once.</p>

    <section class="section" id="anki-section">
      <h2 class="section-label">Anki</h2>
      <div class="status-row">
        <span class="status-dot" id="anki-status-dot"></span>
        <span id="anki-status-text">checking…</span>
      </div>
    </section>

    <section class="section" id="srs-section">
      <h2 class="section-label">Review</h2>
      <div class="stat-row">
        <span>Due now</span>
        <span class="count" id="srs-due-count">…</span>
      </div>
      <button type="button" class="reveal-btn" id="start-review">Start review</button>
      <button type="button" class="link-btn" id="open-words">My words</button>
    </section>


    <section class="section" id="anki-log-section">
      <h2 class="section-label">Added to Anki</h2>
      <ul class="anki-log" id="anki-log"></ul>
    </section>
  </div>
`;

const ankiSection = document.querySelector<HTMLDivElement>('#anki-section')!;
const ankiLogSection = document.querySelector<HTMLDivElement>('#anki-log-section')!;
const srsSection = document.querySelector<HTMLDivElement>('#srs-section')!;
const ankiStatusDot = document.querySelector<HTMLSpanElement>('#anki-status-dot')!;
const ankiStatusText = document.querySelector<HTMLSpanElement>('#anki-status-text')!;
const dictLoading = document.querySelector<HTMLParagraphElement>('#dict-loading')!;
const srsDueCount = document.querySelector<HTMLSpanElement>('#srs-due-count')!;
const ankiLogList = document.querySelector<HTMLUListElement>('#anki-log')!;
const startReviewButton = document.querySelector<HTMLButtonElement>('#start-review')!;
const openOptionsButton = document.querySelector<HTMLButtonElement>('#open-options')!;
const openWordsButton = document.querySelector<HTMLButtonElement>('#open-words')!;

function setVisibleSection(backend: ReviewBackend) {
  ankiSection.style.display = backend === 'anki' ? '' : 'none';
  ankiLogSection.style.display = backend === 'anki' ? '' : 'none';
  srsSection.style.display = backend === 'srs' ? '' : 'none';
}

startReviewButton.addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/review.html') });
});

openWordsButton.addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/review.html#words') });
});

openOptionsButton.addEventListener('click', () => {
  void browser.runtime.openOptionsPage();
});

function renderAnkiLog(entries: { term: string; addedAt: number }[]) {
  if (entries.length === 0) {
    ankiLogList.innerHTML = `<li class="empty">Nothing yet — press “+ Anki” on a word card.</li>`;
    return;
  }
  ankiLogList.replaceChildren(
    ...entries.map((entry) => {
      const li = document.createElement('li');
      const term = document.createElement('span');
      term.lang = 'ja';
      term.textContent = entry.term;
      const when = document.createElement('span');
      when.className = 'when';
      when.textContent = formatRelativeTime(entry.addedAt);
      li.append(term, when);
      return li;
    }),
  );
}

function formatRelativeTime(timestamp: number): string {
  const minutes = Math.round((Date.now() - timestamp) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

async function init() {
  const settings = await getSettings();
  setVisibleSection(settings.reviewBackend);
  onSettingsChanged((next) => setVisibleSection(next.reviewBackend));

  // No point pinging AnkiConnect or reading the Anki log in mini-SRS mode -
  // both sections are hidden, and the user may not even have Anki running.
  if (settings.reviewBackend === 'anki') {
    void pingAnkiConnect().then((connected) => {
      ankiStatusDot.classList.add(connected ? 'connected' : 'disconnected');
      ankiStatusText.textContent = connected ? 'connected' : 'not responding';
    });

    void getAnkiLog().then(renderAnkiLog);
  }

  // Which dictionary and how many entries is a detail for the settings
  // page; here the user only needs to know when lookups won't work yet -
  // during the one-time load after install or an update. Shown only if
  // that takes noticeably long, so it never flickers on a normal open.
  const loadingTimer = setTimeout(() => {
    dictLoading.hidden = false;
  }, 300);
  void requestDictionaryCount()
    .then((count) => {
      clearTimeout(loadingTimer);
      if (count === null) {
        dictLoading.textContent = 'The dictionary is unavailable — try restarting the browser.';
        dictLoading.hidden = false;
      } else {
        dictLoading.hidden = true;
      }
    })
    .catch(() => {
      clearTimeout(loadingTimer);
      dictLoading.textContent = 'The dictionary is unavailable — try restarting the browser.';
      dictLoading.hidden = false;
    });

  void requestDueSrsCount().then((count) => {
    srsDueCount.textContent = `${count.toLocaleString('en-US')}`;
  });
}

void init();
