import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import type { KanjiInfo } from '../../utils/kanji/types.ts';

/**
 * KANJIDIC2 XML -> public/dictionary/kanjidic.json: one compact record per
 * kanji (readings, English meanings, strokes, grade), keyed by the
 * character. Everything else KANJIDIC2 carries (dictionary indexes,
 * codepoints, other languages' meanings) is dropped.
 */
const SRC = process.argv[2] ?? 'data/raw/kanjidic2.xml';
const OUT = process.argv[3] ?? 'public/dictionary/kanjidic.json';

const ARRAY_TAGS = new Set(['character', 'rmgroup', 'reading', 'meaning', 'stroke_count']);

type Text = string | number | { '#text'?: string | number; [attribute: string]: unknown };

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function textOf(node: Text): string {
  return String(typeof node === 'object' ? (node['#text'] ?? '') : node);
}

export function parseCharacter(raw: any): KanjiInfo {
  const groups = toArray(raw.reading_meaning?.rmgroup);
  const readings = groups.flatMap((g: any) => toArray<Text>(g.reading));
  const ofType = (type: string) =>
    readings.filter((r) => typeof r === 'object' && r['@_r_type'] === type).map(textOf);
  // Meanings without an m_lang attribute are the English ones.
  const meanings = groups
    .flatMap((g: any) => toArray<Text>(g.meaning))
    .filter((m) => typeof m !== 'object' || m['@_m_lang'] === undefined)
    .map(textOf);
  const grade = raw.misc?.grade;
  return {
    literal: String(raw.literal),
    on: ofType('ja_on'),
    kun: ofType('ja_kun'),
    meanings,
    strokes: Number(toArray(raw.misc?.stroke_count)[0] ?? 0),
    grade: grade === undefined ? null : Number(grade),
  };
}

function main() {
  console.log(`Reading ${SRC}...`);
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    isArray: (name) => ARRAY_TAGS.has(name),
    // Keep readings like "0" or numbers-as-text as written.
    parseTagValue: false,
  });
  const doc = parser.parse(readFileSync(SRC, 'utf-8'));
  const characters = toArray(doc.kanjidic2.character).map(parseCharacter);
  // Only kanji that have a reading or meaning are worth shipping.
  const useful = characters.filter((k) => k.on.length + k.kun.length + k.meanings.length > 0);
  const byLiteral = Object.fromEntries(useful.map((k) => [k.literal, k]));

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(byLiteral));
  console.log(`Wrote ${useful.length} kanji to ${OUT}`);
}

// Run as a script (npm run build:kanjidic), not when a test imports parseCharacter().
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
