/** One Tatoeba sentence JMdict links to a word's sense. */
export interface ExampleSentence {
  /** Which sense of the entry it illustrates (0-based, as in DictionaryEntry.senses). */
  senseIndex: number;
  /** The word as it's written inside the sentence (読みました for 読む), for highlighting. */
  form: string;
  japanese: string;
  english: string;
  /** Tatoeba's sentence number - https://tatoeba.org/sentences/show/<id>. */
  tatoebaId: number;
}

/**
 * The bundled file's shape, `public/dictionary/examples.json`: entry id ->
 * [senseIndex, tatoebaId, form, japanese, english] tuples (arrays rather
 * than objects keep ~32k sentences a few MB smaller).
 */
export type ExampleTuple = [senseIndex: number, tatoebaId: number, form: string, japanese: string, english: string];
export type ExamplesFile = Record<string, ExampleTuple[]>;
