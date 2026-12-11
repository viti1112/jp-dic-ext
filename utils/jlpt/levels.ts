/** JLPT levels, easiest first - the order courses are listed and lists are deduplicated in. */
export const JLPT_LEVELS = ['n5', 'n4', 'n3', 'n2', 'n1'] as const;

export type JlptLevel = (typeof JLPT_LEVELS)[number];

/** public/jlpt/jlpt.json: JMdict entry ids per level, in study order (see scripts/jlpt/parse-jlpt.ts). */
export interface JlptFile {
  levels: Record<JlptLevel, number[]>;
}

export interface JlptLevelInfo {
  /** "JLPT N5" - also the name of the word group the course fills. */
  name: string;
  /** One line on what the level means. */
  summary: string;
  /** Free users get N5 as a taste; every other level needs KanjiFlow Pro. */
  pro: boolean;
}

export const JLPT_LEVEL_INFO: Record<JlptLevel, JlptLevelInfo> = {
  n5: { name: 'JLPT N5', summary: 'First steps: everyday basics, greetings, numbers, time.', pro: false },
  n4: { name: 'JLPT N4', summary: 'Daily life: simple conversations and short texts.', pro: true },
  n3: { name: 'JLPT N3', summary: 'The bridge: newspaper headlines, natural speech.', pro: true },
  n2: { name: 'JLPT N2', summary: 'Working Japanese: news, articles, business talk.', pro: true },
  n1: { name: 'JLPT N1', summary: 'Mastery: literature, editorials, abstract topics.', pro: true },
};

export function isJlptLevel(value: unknown): value is JlptLevel {
  return typeof value === 'string' && (JLPT_LEVELS as readonly string[]).includes(value);
}

/** Validates a parsed jlpt.json; anything malformed is null rather than a half-trusted course list. */
export function parseJlptFile(raw: unknown): JlptFile | null {
  const levels = (raw as { levels?: unknown } | null)?.levels;
  if (typeof levels !== 'object' || levels === null) return null;
  const parsed = {} as Record<JlptLevel, number[]>;
  for (const level of JLPT_LEVELS) {
    const ids = (levels as Record<string, unknown>)[level];
    if (!Array.isArray(ids) || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) return null;
    parsed[level] = ids as number[];
  }
  return { levels: parsed };
}

/** Fetches and validates the bundled lists. */
export async function loadJlptFile(url: string, fetchFn: typeof fetch = fetch): Promise<JlptFile> {
  const response = await fetchFn(url);
  if (!response.ok) throw new Error(`Loading the JLPT lists failed: HTTP ${response.status}`);
  const file = parseJlptFile(await response.json());
  if (!file) throw new Error('The JLPT lists are malformed');
  return file;
}
