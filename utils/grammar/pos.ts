import type { DictionaryEntry } from '../dictionary/types.ts';

/** JMdict part-of-speech codes in plain words. Codes not listed here (archaic classes, rare tags) are shown as-is. */
const POS_LABELS: Record<string, string> = {
  n: 'noun',
  'n-adv': 'adverbial noun',
  'n-t': 'time noun',
  'n-pref': 'noun prefix',
  'n-suf': 'noun suffix',
  pn: 'pronoun',
  num: 'number',
  ctr: 'counter',
  'adj-i': 'i-adjective',
  'adj-ix': 'i-adjective (いい/よい)',
  'adj-na': 'na-adjective',
  'adj-no': 'takes の before a noun',
  'adj-pn': 'pre-noun adjective',
  'adj-t': 'たる-adjective',
  'adj-f': 'used before nouns',
  adv: 'adverb',
  'adv-to': 'adverb (takes と)',
  aux: 'auxiliary',
  'aux-v': 'auxiliary verb',
  'aux-adj': 'auxiliary adjective',
  conj: 'conjunction',
  cop: 'copula',
  exp: 'expression',
  int: 'interjection',
  pref: 'prefix',
  suf: 'suffix',
  prt: 'particle',
  unc: 'unclassified',
  v1: 'ichidan verb',
  'v1-s': 'ichidan verb (くれる type)',
  vk: 'irregular verb (来る)',
  vs: 'becomes a verb with する',
  'vs-i': 'irregular する verb',
  'vs-s': 'する verb (special)',
  'vs-c': 'す verb (archaic する)',
  vz: 'ずる verb',
  vi: 'intransitive',
  vt: 'transitive',
};

const GODAN_ENDINGS: Record<string, string> = {
  v5u: 'う', 'v5u-s': 'う', v5k: 'く', 'v5k-s': 'く', v5g: 'ぐ', v5s: 'す', v5t: 'つ',
  v5n: 'ぬ', v5b: 'ぶ', v5m: 'む', v5r: 'る', 'v5r-i': 'る', v5aru: 'る',
};

export function posLabel(tag: string): string {
  if (POS_LABELS[tag]) return POS_LABELS[tag];
  if (GODAN_ENDINGS[tag]) return `godan verb (${GODAN_ENDINGS[tag]})`;
  return tag;
}

export interface GrammarSummary {
  /** What kind of word it is, e.g. "Verb", "Noun", "na-adjective". */
  kind: string;
  /** Conjugation group, for verbs and adjectives; null when it doesn't conjugate. */
  group: string | null;
  transitivity: string | null;
  /** Other things worth knowing: "Becomes a verb with する", "Takes の before a noun". */
  notes: string[];
}

const KIND_BY_TAG: [test: (tag: string) => boolean, kind: string][] = [
  [(t) => t.startsWith('v5') || t.startsWith('v1') || t === 'vk' || t === 'vs-i' || t === 'vs-s' || t === 'vz', 'Verb'],
  [(t) => t === 'adj-i' || t === 'adj-ix', 'i-adjective'],
  [(t) => t === 'adj-na', 'na-adjective'],
  [(t) => t === 'adj-pn' || t === 'adj-t' || t === 'adj-f', 'Adjective'],
  [(t) => t === 'adv' || t === 'adv-to', 'Adverb'],
  [(t) => t === 'pn', 'Pronoun'],
  [(t) => t.startsWith('n') || t === 'ctr' || t === 'num', 'Noun'],
  [(t) => t === 'exp', 'Expression'],
  [(t) => t === 'prt', 'Particle'],
  [(t) => t === 'int', 'Interjection'],
  [(t) => t === 'conj', 'Conjunction'],
  [(t) => t === 'pref' || t === 'suf', 'Prefix / suffix'],
  [(t) => t.startsWith('aux'), 'Auxiliary'],
];

function kindOf(tags: readonly string[]): string {
  for (const [test, kind] of KIND_BY_TAG) if (tags.some(test)) return kind;
  return 'Word';
}

function groupOf(tags: readonly string[]): string | null {
  for (const tag of tags) {
    if (tag === 'v5k-s') return 'Group 1 (godan) - ends in く, with irregular te/ta forms (行って, 行った)';
    if (tag === 'v5r-i') return 'Group 1 (godan) - irregular: the negative is ない';
    if (GODAN_ENDINGS[tag]) return `Group 1 (godan) - ends in ${GODAN_ENDINGS[tag]}, and that last kana changes from form to form`;
    if (tag.startsWith('v1')) return 'Group 2 (ichidan) - drop る and add the ending';
    if (tag === 'vk') return 'Group 3 (irregular) - 来る';
    if (tag === 'vs-i' || tag === 'vs-s') return 'Group 3 (irregular) - する';
    if (tag === 'adj-i') return 'i-adjective - drop い: 〜くない, 〜かった';
    if (tag === 'adj-ix') return 'i-adjective, irregular - conjugates from よい: よくない, よかった';
    if (tag === 'adj-na') return 'na-adjective - な before a noun, だ/です at the end';
  }
  return null;
}

/** The grammar of a dictionary entry in plain words, from the part-of-speech tags of all its senses. */
export function grammarSummary(entry: DictionaryEntry): GrammarSummary {
  const tags = [...new Set(entry.senses.flatMap((sense) => sense.pos))];
  const transitive = tags.includes('vt');
  const intransitive = tags.includes('vi');
  const transitivity =
    transitive && intransitive
      ? 'Both transitive and intransitive'
      : transitive
        ? 'Transitive - acts on an object marked with を'
        : intransitive
          ? 'Intransitive - no direct object'
          : null;
  const kind = kindOf(tags);
  const notes: string[] = [];
  if (tags.includes('vs') && kind !== 'Verb') notes.push('Becomes a verb with する');
  if (tags.includes('adj-no')) notes.push('Takes の before a noun, like an adjective');
  if (tags.includes('adv-to')) notes.push('Often followed by と');
  return { kind, group: groupOf(tags), transitivity, notes };
}
