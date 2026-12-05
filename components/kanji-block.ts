import { alignReadings, kanjiIn, kunParts } from '@/utils/kanji/readings.ts';
import type { KanjiInfo } from '@/utils/kanji/types.ts';

export const KANJI_STYLES = `
  .kanji-list { flex: 1 0 100%; margin-top: 6px; display: grid; gap: 6px; }
  .kanji { display: flex; gap: 10px; align-items: flex-start; padding: 6px 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.05); }
  .kanji-char { font-size: 28px; line-height: 1.1; font-weight: 500; min-width: 1.1em; text-align: center; }
  .kanji-info { font-size: 12px; line-height: 1.6; min-width: 0; }
  .kanji-label { display: inline-block; width: 30px; color: #8a8a8a; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; }
  .kanji-reading { color: #cfcfcf; }
  .kanji-reading + .kanji-reading::before { content: '、'; color: #6a6a6a; }
  .kanji-reading.used { color: #ffd479; font-weight: 600; }
  .okurigana { color: #8a8a8a; font-weight: 400; }
  .kanji-meta { color: #a8a8a8; }
`;

/** Readings beyond this are rare or name-only; the one the word uses is always shown. */
const MAX_READINGS_PER_KIND = 4;
const MAX_MEANINGS = 3;

function gradeLabel(grade: number | null): string | null {
  if (grade === null) return null;
  if (grade <= 6) return `school grade ${grade}`;
  if (grade === 8) return 'secondary school';
  return 'name kanji';
}

/** Up to `max` readings, keeping `used` in even when it isn't among the first ones. */
function shortList(readings: readonly string[], used: string | undefined): string[] {
  const first = readings.slice(0, MAX_READINGS_PER_KIND);
  return used && readings.includes(used) && !first.includes(used) ? [...first.slice(0, -1), used] : first;
}

function readingEl(reading: string, kind: 'on' | 'kun', used: boolean): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = used ? 'kanji-reading used' : 'kanji-reading';
  if (kind === 'on') {
    el.textContent = reading;
    return el;
  }
  // よ.む -> よ + dimmed む: the part after the dot is written in kana after the kanji.
  const { stem, okurigana } = kunParts(reading);
  const prefix = reading.startsWith('-') ? '-' : '';
  const suffix = reading.endsWith('-') ? '-' : '';
  if (prefix) el.append(dim(prefix));
  el.append(stem);
  if (okurigana) el.append(dim(okurigana));
  if (suffix) el.append(dim(suffix));
  return el;
}

function dim(text: string): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'okurigana';
  el.textContent = text;
  return el;
}

function readingsRow(label: string, readings: readonly string[], kind: 'on' | 'kun', used: string | undefined): HTMLDivElement | null {
  if (readings.length === 0) return null;
  const row = document.createElement('div');
  const labelEl = document.createElement('span');
  labelEl.className = 'kanji-label';
  labelEl.textContent = label;
  labelEl.title = kind === 'on' ? 'On reading - from Chinese, mostly used in compounds' : 'Kun reading - native Japanese, mostly used on its own';
  const list = document.createElement('span');
  list.lang = 'ja';
  list.append(...shortList(readings, used).map((reading) => readingEl(reading, kind, reading === used)));
  row.append(labelEl, list);
  return row;
}

function kanjiEl(info: KanjiInfo, used: string | undefined): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'kanji';

  const char = document.createElement('span');
  char.className = 'kanji-char';
  char.lang = 'ja';
  char.textContent = info.literal;

  const details = document.createElement('div');
  details.className = 'kanji-info';
  const on = readingsRow('ON', info.on, 'on', used);
  const kun = readingsRow('KUN', info.kun, 'kun', used);
  if (on) details.append(on);
  if (kun) details.append(kun);
  const meta = document.createElement('div');
  meta.className = 'kanji-meta';
  meta.textContent = [
    info.meanings.slice(0, MAX_MEANINGS).join(', '),
    `${info.strokes} ${info.strokes === 1 ? 'stroke' : 'strokes'}`,
    gradeLabel(info.grade),
  ]
    .filter(Boolean)
    .join(' · ');
  details.append(meta);

  el.append(char, details);
  return el;
}

/**
 * One row per kanji of `headword`: its on and kun readings, with the one
 * this word uses (worked out from the word's own `reading`) highlighted,
 * plus meanings and stroke count. Null for a kana-only word or when no
 * kanji data came with the lookup.
 */
export function renderKanjiBlock(headword: string, reading: string, kanji: readonly KanjiInfo[] | undefined): HTMLDivElement | null {
  if (!kanji || kanji.length === 0) return null;
  const byLiteral = new Map(kanji.map((info) => [info.literal, info]));
  const infos = kanjiIn(headword)
    .map((char) => byLiteral.get(char))
    .filter((info): info is KanjiInfo => info !== undefined);
  if (infos.length === 0) return null;
  const used = alignReadings(headword, reading, byLiteral) ?? {};
  const block = document.createElement('div');
  block.className = 'kanji-list';
  block.append(...infos.map((info) => kanjiEl(info, used[info.literal])));
  return block;
}
