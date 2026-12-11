import { describe, expect, it, vi } from 'vitest';
import { isJlptLevel, JLPT_LEVEL_INFO, JLPT_LEVELS, loadJlptFile, parseJlptFile } from './levels.ts';

const valid = { levels: { n5: [1, 2], n4: [3], n3: [], n2: [4], n1: [5] } };

describe('levels', () => {
  it('lists N5 first and only N5 is free', () => {
    expect(JLPT_LEVELS[0]).toBe('n5');
    expect(JLPT_LEVELS.filter((level) => !JLPT_LEVEL_INFO[level].pro)).toEqual(['n5']);
    expect(isJlptLevel('n3')).toBe(true);
    expect(isJlptLevel('n6')).toBe(false);
    expect(isJlptLevel(5)).toBe(false);
  });
});

describe('parseJlptFile', () => {
  it('accepts a complete file and rejects malformed ones', () => {
    expect(parseJlptFile(valid)).toEqual(valid);
    expect(parseJlptFile(null)).toBeNull();
    expect(parseJlptFile({})).toBeNull();
    expect(parseJlptFile({ levels: { ...valid.levels, n1: undefined } })).toBeNull();
    expect(parseJlptFile({ levels: { ...valid.levels, n4: [1.5] } })).toBeNull();
    expect(parseJlptFile({ levels: { ...valid.levels, n4: ['3'] } })).toBeNull();
  });
});

describe('loadJlptFile', () => {
  it('fetches and validates the lists', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify(valid)));
    expect(await loadJlptFile('/jlpt.json', ok as never)).toEqual(valid);
    const missing = vi.fn(async () => new Response('', { status: 404 }));
    await expect(loadJlptFile('/jlpt.json', missing as never)).rejects.toThrow('HTTP 404');
    const broken = vi.fn(async () => new Response('{"levels":1}'));
    await expect(loadJlptFile('/jlpt.json', broken as never)).rejects.toThrow('malformed');
  });
});
