// Downloads KANJIDIC2 (EDRDG's kanji dictionary: on/kun readings, meanings,
// stroke counts, school grade, JLPT level for ~13k kanji) for
// `npm run build:kanjidic` (parse-kanjidic.ts). Same EDRDG licence as JMdict.
import { fetchGzipped } from '../jmdict/fetch-jmdict.mjs';

await fetchGzipped(
  ['https://www.edrdg.org/kanjidic/kanjidic2.xml.gz', 'http://ftp.edrdg.org/pub/Nihongo/kanjidic2.xml.gz'],
  process.argv[2] ?? 'data/raw/kanjidic2.xml',
);
