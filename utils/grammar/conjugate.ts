import { DEINFLECT_RULES } from '../deinflect/rules.ts';
import type { DictionaryEntry } from '../dictionary/types.ts';

export interface WordForm {
  /** Plain-words name, e.g. "Polite (ます)". */
  label: string;
  /** The form as written with the headword's kanji, e.g. 読みます. */
  written: string;
  /** The same form in kana, e.g. よみます. */
  reading: string;
}

export interface Conjugation {
  /** The word the forms are built on - the headword itself, or headword + する for a する-noun. */
  base: WordForm;
  forms: WordForm[];
}

/**
 * The deinflection table (utils/deinflect/rules.ts) read backwards: each rule
 * says "kanaIn at the end comes from kanaOut", so swapping kanaOut for kanaIn
 * builds the form. One table for both directions keeps the forms shown here
 * in step with the forms the popup recognises.
 */
const FORMS: [rule: string, label: string][] = [
  ['polite', 'Polite (ます)'],
  ['negative', 'Negative (ない)'],
  ['polite-negative', 'Polite negative'],
  ['past', 'Past (た)'],
  ['polite-past', 'Polite past'],
  ['negative-past', 'Negative past'],
  ['polite-negative-past', 'Polite negative past'],
  ['te-form', 'て-form'],
  ['potential', 'Potential (can do)'],
  ['potential-or-passive', 'Potential / passive'],
  ['passive-or-potential', 'Passive / potential'],
  ['passive', 'Passive'],
  ['causative', 'Causative (make / let)'],
  ['volitional', 'Volitional (let’s)'],
  ['conditional', 'Conditional (ば, if)'],
  ['imperative', 'Imperative (command)'],
  ['adverbial', 'Adverb (〜く)'],
  ['noun-form', 'Noun (〜さ)'],
];

/** Forms a class has no real word for: ある has no potential, passive or causative of its own (あれる, あられる, あらせる). */
const SKIPPED_FORMS: Record<string, string[]> = {
  'v5r-i': ['potential', 'passive', 'causative'],
};

const NA_ADJECTIVE_FORMS: [label: string, suffix: string][] = [
  ['Before a noun', 'な'],
  ['Plain (だ)', 'だ'],
  ['Polite (です)', 'です'],
  ['Negative', 'じゃない'],
  ['Past', 'だった'],
  ['Negative past', 'じゃなかった'],
  ['て-form', 'で'],
  ['Adverb (〜に)', 'に'],
];

const RULE_TAGS = new Set(DEINFLECT_RULES.flatMap((rule) => rule.tagsIn));

function applyForm(text: string, tag: string, ruleName: string): string | null {
  // Several rules can fit: 来る's kanji rules end in る, くる's kana rules in くる. The longest ending is the right one.
  let best: { kanaIn: string; kanaOut: string } | null = null;
  for (const rule of DEINFLECT_RULES) {
    if (rule.name !== ruleName || !rule.tagsIn.includes(tag) || !text.endsWith(rule.kanaOut)) continue;
    if (!best || rule.kanaOut.length > best.kanaOut.length) best = rule;
  }
  return best && text.slice(0, text.length - best.kanaOut.length) + best.kanaIn;
}

function irregularForm(tag: string, ruleName: string, written: string, reading: string): WordForm | null {
  // ある's negative is a different word: ない, not あらない.
  if (tag !== 'v5r-i' || !reading.endsWith('ある')) return null;
  const replace = (text: string, ending: string) => text.replace(/(?:ある|有る|在る)$/, ending);
  if (ruleName === 'negative') return { label: '', written: replace(written, 'ない'), reading: replace(reading, 'ない') };
  if (ruleName === 'negative-past') return { label: '', written: replace(written, 'なかった'), reading: replace(reading, 'なかった') };
  return null;
}

function conjugates(text: string, tag: string): boolean {
  return FORMS.some(([ruleName]) => applyForm(text, tag, ruleName) !== null);
}

/**
 * The first kanji spelling the rules can conjugate, else the kana. する's
 * only kanji spelling is 為る, whose ending isn't する; a する-noun (勉強)
 * gets its する added later, so any spelling of it will do.
 */
function writtenSpelling(kanji: readonly string[], reading: string, tag: string): string {
  if (tag === 'vs' || tag === 'adj-na') return kanji[0] ?? reading;
  return kanji.find((spelling) => conjugates(spelling, tag)) ?? reading;
}

function conjugatableTag(entry: DictionaryEntry): string | null {
  for (const tag of entry.senses.flatMap((sense) => sense.pos)) {
    if (RULE_TAGS.has(tag) || tag === 'adj-na') return tag;
  }
  return null;
}

/**
 * The common forms of a verb or adjective, written both with its kanji and
 * in kana: 読む -> 読みます / よみます, 読まない / よまない, ... A する-noun
 * (勉強) is conjugated as 勉強する. Null for words that don't conjugate.
 */
export function conjugate(entry: DictionaryEntry): Conjugation | null {
  const tag = conjugatableTag(entry);
  const reading = entry.readings[0];
  if (!tag || !reading) return null;
  let written = writtenSpelling(entry.kanji, reading, tag);
  let kana = reading;

  if (tag === 'adj-na') {
    return {
      base: { label: 'Dictionary form', written, reading: kana },
      forms: NA_ADJECTIVE_FORMS.map(([label, suffix]) => ({ label, written: written + suffix, reading: kana + suffix })),
    };
  }
  if (tag === 'vs' && !kana.endsWith('する')) {
    written += 'する';
    kana += 'する';
  }

  const skip = SKIPPED_FORMS[tag] ?? [];
  const forms: WordForm[] = [];
  for (const [ruleName, label] of FORMS) {
    if (skip.includes(ruleName)) continue;
    const irregular = irregularForm(tag, ruleName, written, kana);
    const formWritten = irregular?.written ?? applyForm(written, tag, ruleName);
    const formReading = irregular?.reading ?? applyForm(kana, tag, ruleName);
    if (formWritten && formReading) forms.push({ label, written: formWritten, reading: formReading });
  }
  return forms.length > 0 ? { base: { label: 'Dictionary form', written, reading: kana }, forms } : null;
}
