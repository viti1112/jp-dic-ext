import { describe, expect, it } from 'vitest';
import { isInHoverZone } from './hover-zone.ts';

// A 20x20 character at (100,100), with the popup 4px below it.
const anchor = { left: 100, top: 100, right: 120, bottom: 120 };
const below = { left: 100, top: 124, right: 400, bottom: 224 };
const above = { left: 100, top: 0, right: 400, bottom: 96 };

describe('isInHoverZone', () => {
  it('is true on the hovered character', () => {
    expect(isInHoverZone(110, 110, anchor, below, 0)).toBe(true);
  });

  it('is true in the gap straight below the character, on the way to the popup', () => {
    expect(isInHoverZone(110, 122, anchor, below, 0)).toBe(true);
  });

  it('is true anywhere inside the popup, including far from the character', () => {
    expect(isInHoverZone(390, 220, anchor, below, 0)).toBe(true);
  });

  it('is false beside the character, where the next word starts', () => {
    expect(isInHoverZone(130, 110, anchor, below, 0)).toBe(false);
  });

  it('is false in the gap beside the character, not just under it', () => {
    expect(isInHoverZone(300, 122, anchor, below, 0)).toBe(false);
  });

  it('covers the gap above the character when the popup is flipped above it', () => {
    expect(isInHoverZone(110, 98, anchor, above, 0)).toBe(true);
    expect(isInHoverZone(110, 140, anchor, above, 0)).toBe(false);
  });

  it('allows a little slack around the boxes', () => {
    expect(isInHoverZone(124, 110, anchor, below, 6)).toBe(true);
    expect(isInHoverZone(124, 110, anchor, below, 0)).toBe(false);
  });
});
