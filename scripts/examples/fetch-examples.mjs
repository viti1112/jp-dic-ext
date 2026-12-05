// Downloads JMdict_e_examp - JMdict with example sentences from the Tatoeba
// project attached to word senses - for `npm run build:examples`
// (parse-examples.ts). Same EDRDG licence as JMdict; the sentences
// themselves are Tatoeba's, CC BY 2.0 FR.
import { fetchGzipped } from '../jmdict/fetch-jmdict.mjs';

await fetchGzipped(
  ['https://www.edrdg.org/pub/Nihongo/JMdict_e_examp.gz', 'http://ftp.edrdg.org/pub/Nihongo/JMdict_e_examp.gz'],
  process.argv[2] ?? 'data/raw/JMdict_e_examp',
);
