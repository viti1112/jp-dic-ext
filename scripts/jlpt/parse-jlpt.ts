import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JLPT_LEVELS, type JlptFile, type JlptLevel } from '../../utils/jlpt/levels.ts';

/**
 * data/jlpt/n5.csv ... n1.csv (see fetch-jlpt.mjs) -> public/jlpt/jlpt.json:
 * JMdict entry ids per level, in list order. A word listed at more than one
 * level is kept only at the easiest one, so the courses never overlap.
 */
const SRC_DIR = process.argv[2] ?? 'data/jlpt';
const OUT = process.argv[3] ?? 'public/jlpt/jlpt.json';

/** The entry ids of one list's rows (first column, `jmdict_seq`), in order, without the header or duplicates. */
export function parseJlptCsv(csv: string): number[] {
  const ids: number[] = [];
  for (const line of csv.split(/\r?\n/).slice(1)) {
    const id = Number(line.split(',', 1)[0]);
    if (Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Every level's ids, easiest level first; a word already in an easier level is dropped from the harder one. */
export function buildJlptFile(csvByLevel: Record<JlptLevel, string>): JlptFile {
  const seen = new Set<number>();
  const levels = {} as Record<JlptLevel, number[]>;
  for (const level of JLPT_LEVELS) {
    levels[level] = parseJlptCsv(csvByLevel[level]).filter((id) => !seen.has(id));
    for (const id of levels[level]) seen.add(id);
  }
  return { levels };
}

function main() {
  const csvByLevel = Object.fromEntries(JLPT_LEVELS.map((level) => [level, readFileSync(join(SRC_DIR, `${level}.csv`), 'utf-8')]));
  const file = buildJlptFile(csvByLevel as Record<JlptLevel, string>);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(file)}\n`);
  console.log(`Wrote ${JLPT_LEVELS.map((level) => `${level.toUpperCase()}: ${file.levels[level].length}`).join(', ')} to ${OUT}`);
}

// Run as a script (npm run build:jlpt), not when a test imports the parsers.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
