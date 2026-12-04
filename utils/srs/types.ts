/** Self-contained snapshot, not a live join to the dictionary - a card still reviews correctly even if the dictionary data changes later. */
export interface SrsCard {
  id: number;
  entryId: number;
  headword: string;
  reading: string;
  glosses: string;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  dueAt: number;
  lastReviewedAt: number | null;
  /** Ids of the user's word groups this card is in - absent on cards saved before groups existed, which means "none". */
  groupIds?: number[];
}

export type NewSrsCard = Omit<SrsCard, 'id'>;

/** Mirrors Anki's four review buttons; mapped to SM-2's 0-5 quality scale in scheduler.ts. */
export type ReviewQuality = 'again' | 'hard' | 'good' | 'easy';

/** A named, user-made group of words. A word can be in any number of groups. */
export interface SrsGroup {
  id: number;
  name: string;
  createdAt: number;
}
