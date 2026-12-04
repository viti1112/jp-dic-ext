import { requestAllSrsCards } from '@/utils/messaging.ts';
import { answer, isRoundOver, startRound, type PracticeRound } from '@/utils/srs/practice.ts';
import { bindSpeak, contentRoot, flashcardHtml } from './view-utils.ts';

/** Free practice over every word in the list - repeatable as often as wanted, never touches the SRS schedule. */
export async function showPractice(isCurrent: () => boolean): Promise<void> {
  const cards = await requestAllSrsCards();
  if (!isCurrent()) return;
  if (cards === null) {
    contentRoot().innerHTML = `<div class="card"><div class="empty-state">Не удалось загрузить список слов — попробуйте обновить страницу.</div></div>`;
    return;
  }
  if (cards.length === 0) {
    contentRoot().innerHTML = `
      <div class="card">
        <div class="empty-state">Список пуст. Наведите на слово на странице и нажмите «+ SRS», чтобы добавить его.</div>
      </div>
    `;
    return;
  }

  let round: PracticeRound = startRound(cards);
  let revealed = false;

  function render(): void {
    const content = contentRoot();
    if (isRoundOver(round)) {
      content.innerHTML = `
        <div class="card">
          <div class="empty-state">Круг пройден — все ${round.total} ${pluralWords(round.total)} вспомнены.</div>
          <div class="button-row">
            <button type="button" class="reveal-btn" id="again-round">Ещё раз</button>
            <a class="secondary-btn" href="#words">К списку</a>
          </div>
        </div>
      `;
      content.querySelector<HTMLButtonElement>('#again-round')!.addEventListener('click', () => {
        round = startRound(cards!);
        revealed = false;
        render();
      });
      return;
    }
    const card = round.queue[0]!;
    content.innerHTML = `
      <div class="progress">Вспомнено ${round.remembered} из ${round.total} · свободное повторение, расписание не меняется</div>
      <div class="card">
        ${flashcardHtml(card, revealed)}
        ${
          revealed
            ? `<div class="rate-row">
                 <button class="practice-btn" type="button" data-remembered="false">Не помню</button>
                 <button class="practice-btn" type="button" data-remembered="true">Помню</button>
               </div>`
            : `<button class="reveal-btn" type="button" id="reveal">Показать ответ</button>`
        }
      </div>
    `;
    bindSpeak(content, card);
    if (!revealed) {
      content.querySelector<HTMLButtonElement>('#reveal')!.addEventListener('click', () => {
        revealed = true;
        render();
      });
      return;
    }
    for (const button of content.querySelectorAll<HTMLButtonElement>('.practice-btn')) {
      button.addEventListener('click', () => {
        round = answer(round, button.dataset.remembered === 'true');
        revealed = false;
        render();
      });
    }
  }

  render();
}

/** слово / слова / слов for Russian counts. */
export function pluralWords(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'слово';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'слова';
  return 'слов';
}
