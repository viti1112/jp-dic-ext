/** One kanji's entry from KANJIDIC2, trimmed to what the lookup popup shows. */
export interface KanjiInfo {
  /** The character itself, e.g. "読". */
  literal: string;
  /** On'yomi (音読み), in katakana as KANJIDIC2 gives them, e.g. ["ドク", "トク", "トウ"]. */
  on: string[];
  /**
   * Kun'yomi (訓読み), in hiragana. A "." marks where the okurigana starts
   * ("よ.む" = 読む), a leading or trailing "-" a prefix or suffix reading.
   */
  kun: string[];
  /** English meanings. */
  meanings: string[];
  strokes: number;
  /** Japanese school grade 1-6, 8 = other jōyō kanji, 9-10 = jinmeiyō (name) kanji; null if neither. */
  grade: number | null;
}
