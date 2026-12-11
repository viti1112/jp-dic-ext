import { describe, expect, it } from 'vitest';
import { buildJlptFile, parseJlptCsv } from './parse-jlpt.ts';

const csv = (...ids: (number | string)[]) => ['jmdict_seq,kana,kanji,waller_definition', ...ids.map((id) => `${id},かな,漢字,"meaning, with comma"`)].join('\r\n');

describe('parseJlptCsv', () => {
  it('reads the ids in order, skipping the header, blanks, junk and repeats', () => {
    expect(parseJlptCsv(`${csv(3, 1, 'x', 3, 0, 2)}\r\n`)).toEqual([3, 1, 2]);
  });
});

describe('buildJlptFile', () => {
  it('keeps a word only at its easiest level', () => {
    const file = buildJlptFile({ n5: csv(1, 2), n4: csv(2, 3), n3: csv(4), n2: csv(1, 5), n1: csv(6, 4) });
    expect(file.levels).toEqual({ n5: [1, 2], n4: [3], n3: [4], n2: [5], n1: [6] });
  });
});
