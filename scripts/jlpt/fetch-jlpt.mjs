// Downloads the JLPT vocabulary lists for `npm run build:jlpt` (parse-jlpt.ts):
// Jonathan Waller's N5-N1 lists (tanos.co.uk, CC BY) with a JMdict entry id
// added to every word by stephenmk/yomitan-jlpt-vocab (CC BY-SA 4.0).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://raw.githubusercontent.com/stephenmk/yomitan-jlpt-vocab/main/original_data';
const OUT_DIR = process.argv[2] ?? 'data/jlpt';

mkdirSync(OUT_DIR, { recursive: true });
for (const level of ['n5', 'n4', 'n3', 'n2', 'n1']) {
  const response = await fetch(`${BASE}/${level}.csv`);
  if (!response.ok) throw new Error(`Downloading ${level}.csv failed: HTTP ${response.status}`);
  writeFileSync(join(OUT_DIR, `${level}.csv`), await response.text());
  console.log(`Saved ${level}.csv`);
}
