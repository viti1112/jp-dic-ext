import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExampleTuple, ExamplesFile } from '../../utils/examples/types.ts';

/**
 * JMdict_e_examp (JMdict with Tatoeba example sentences attached to senses)
 * -> public/dictionary/examples.json: entry id -> its sentences. Only the
 * <example> elements are kept; the rest of the entry is already in
 * jmdict-en.json. A plain scan instead of an XML parser: the file is ~70 MB
 * and declares hundreds of DTD entities, and the few elements needed here
 * are simple and never nest.
 */
const SRC = process.argv[2] ?? 'data/raw/JMdict_e_examp';
const OUT = process.argv[3] ?? 'public/dictionary/examples.json';

const XML_ESCAPES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => XML_ESCAPES[name]!);
}

function tag(block: string, pattern: RegExp): string | null {
  const match = pattern.exec(block);
  return match ? unescapeXml(match[1]!.trim()) : null;
}

/** The examples of one <entry>...</entry> block, numbered by the sense they're in. */
export function parseEntryExamples(entryXml: string): { entryId: number; examples: ExampleTuple[] } | null {
  const entryId = Number(tag(entryXml, /<ent_seq>(\d+)<\/ent_seq>/));
  if (!entryId) return null;
  const examples: ExampleTuple[] = [];
  entryXml.split('<sense>').slice(1).forEach((sense, senseIndex) => {
    for (const example of sense.split('<example>').slice(1)) {
      const tatoebaId = Number(tag(example, /<ex_srce exsrc_type="tat">(\d+)<\/ex_srce>/));
      const form = tag(example, /<ex_text>([\s\S]*?)<\/ex_text>/);
      const japanese = tag(example, /<ex_sent xml:lang="jpn">([\s\S]*?)<\/ex_sent>/);
      const english = tag(example, /<ex_sent xml:lang="eng">([\s\S]*?)<\/ex_sent>/);
      if (tatoebaId && form && japanese && english) examples.push([senseIndex, tatoebaId, form, japanese, english]);
    }
  });
  return { entryId, examples };
}

export function parseExamples(xml: string): ExamplesFile {
  const file: ExamplesFile = {};
  for (const entryXml of xml.split('<entry>').slice(1)) {
    if (!entryXml.includes('<example>')) continue;
    const parsed = parseEntryExamples(entryXml);
    if (parsed && parsed.examples.length > 0) file[parsed.entryId] = parsed.examples;
  }
  return file;
}

function main() {
  console.log(`Reading ${SRC}...`);
  const file = parseExamples(readFileSync(SRC, 'utf-8'));
  const entries = Object.keys(file).length;
  const sentences = Object.values(file).reduce((sum, list) => sum + list.length, 0);
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(file));
  console.log(`Wrote ${sentences} example sentences for ${entries} words to ${OUT}`);
}

// Run as a script (npm run build:examples), not when a test imports the parsers.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
