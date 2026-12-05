import type { KanjiInfo } from './types.ts';

/** CJK ideographs (incl. extension A and compatibility forms); not kana, not 々. */
export function isKanji(char: string): boolean {
  return /[㐀-䶿一-鿿豈-﫿]/.test(char);
}

/** The distinct kanji in `text`, in order of first appearance. */
export function kanjiIn(text: string): string[] {
  return [...new Set([...text].filter(isKanji))];
}

export function toHiragana(text: string): string {
  return text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

/** "よ.む" -> stem よ, okurigana む; "-よ.み" -> stem よ (the dash marks a prefix/suffix reading). */
export function kunParts(kun: string): { stem: string; okurigana: string } {
  const [stem = '', okurigana = ''] = kun.replace(/-/g, '').split('.');
  return { stem, okurigana };
}

// Rendaku: a later part of a compound often starts voiced (か -> が, は -> ば or ぱ).
const VOICED: Record<string, string[]> = {
  か: ['が'], き: ['ぎ'], く: ['ぐ'], け: ['げ'], こ: ['ご'],
  さ: ['ざ'], し: ['じ'], す: ['ず'], せ: ['ぜ'], そ: ['ぞ'],
  た: ['だ'], ち: ['ぢ', 'じ'], つ: ['づ', 'ず'], て: ['で'], と: ['ど'],
  は: ['ば', 'ぱ'], ひ: ['び', 'ぴ'], ふ: ['ぶ', 'ぷ'], へ: ['べ', 'ぺ'], ほ: ['ぼ', 'ぽ'],
};
// Before another kanji, a reading ending in つ/く/ち/き often shrinks to っ (がく + こう = がっこう).
const SOKUON_ENDINGS = new Set(['つ', 'く', 'ち', 'き']);

/** Every way `kana` may be spelled at this place in a word. */
function variants(kana: string, notFirst: boolean, notLast: boolean): string[] {
  const forms = [kana];
  const first = kana[0]!;
  if (notFirst) for (const voiced of VOICED[first] ?? []) forms.push(voiced + kana.slice(1));
  if (notLast && kana.length > 1 && SOKUON_ENDINGS.has(kana.at(-1)!)) {
    for (const form of [...forms]) forms.push(`${form.slice(0, -1)}っ`);
  }
  return forms;
}

/**
 * The kana each of a kanji's readings can stand for, paired with the
 * reading as KANJIDIC2 writes it - best guesses first: a kun reading whose
 * okurigana is exactly the kana written after the kanji (一つ -> ひと.つ, not
 * the prefix ひと-), then plain readings, then prefix/suffix ones.
 */
function candidates(info: KanjiInfo, writtenAfter: string): { reading: string; kana: string }[] {
  const rank = (reading: string, okurigana: string) => {
    if (okurigana && writtenAfter.startsWith(okurigana)) return 0;
    return reading.includes('-') ? 2 : 1;
  };
  return [
    ...info.on.map((on) => ({ reading: on, kana: toHiragana(on), rank: rank(on, '') })),
    ...info.kun.map((kun) => {
      const { stem, okurigana } = kunParts(kun);
      return { reading: kun, kana: stem, rank: rank(kun, okurigana) };
    }),
  ]
    .filter((c) => c.kana.length > 0)
    .sort((a, b) => a.rank - b.rank);
}

/**
 * Which listed reading each kanji of `word` takes, given the whole word's
 * kana `reading`: 読書/どくしょ -> 読: ドク, 書: ショ; 読む/よむ -> 読: よ.む.
 * Follows the usual sound changes (rendaku voicing, っ before another
 * kanji). Returns null when the reading can't be split over the kanji -
 * jukujikun like 今日/きょう belong to the whole word - or a kanji is
 * missing from `kanji`; better no highlight than a wrong one.
 */
export function alignReadings(word: string, reading: string, kanji: ReadonlyMap<string, KanjiInfo>): Record<string, string> | null {
  const chars = [...word];
  const target = toHiragana(reading);
  const found: Record<string, string> = {};

  function walk(charIndex: number, readingIndex: number): boolean {
    if (charIndex === chars.length) return readingIndex === target.length;
    const char = chars[charIndex]!;
    if (!isKanji(char)) {
      const kana = toHiragana(char);
      return target.startsWith(kana, readingIndex) && walk(charIndex + 1, readingIndex + kana.length);
    }
    const info = kanji.get(char);
    if (!info) return false;
    const nextIsKanji = charIndex + 1 < chars.length && isKanji(chars[charIndex + 1]!);
    for (const { reading: listed, kana } of candidates(info, toHiragana(chars.slice(charIndex + 1).join('')))) {
      for (const form of variants(kana, charIndex > 0, nextIsKanji)) {
        if (!target.startsWith(form, readingIndex)) continue;
        const previous = found[char];
        found[char] = listed;
        if (walk(charIndex + 1, readingIndex + form.length)) return true;
        if (previous === undefined) delete found[char];
        else found[char] = previous;
      }
    }
    return false;
  }

  return walk(0, 0) ? found : null;
}
