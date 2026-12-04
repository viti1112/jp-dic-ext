export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Slack around each box, so a slightly unsteady or diagonal move toward the popup doesn't count as leaving it. */
export const HOVER_ZONE_TOLERANCE_PX = 6;

/**
 * True while the cursor is on the hovered character (`anchor`), inside the
 * popup, or in the strip between them. While it is, the content script
 * keeps the popup as it is - no new lookup, no hiding - so the user can move
 * from the word down (or up) into the popup and click its buttons without
 * having to pin it first, even after letting go of the modifier key.
 */
export function isInHoverZone(x: number, y: number, anchor: Box, popup: Box, tolerance = HOVER_ZONE_TOLERANCE_PX): boolean {
  const inside = (left: number, top: number, right: number, bottom: number) =>
    x >= left - tolerance && x <= right + tolerance && y >= top - tolerance && y <= bottom + tolerance;
  if (inside(anchor.left, anchor.top, anchor.right, anchor.bottom)) return true;
  if (inside(popup.left, popup.top, popup.right, popup.bottom)) return true;
  // The gap between the two, as wide as the hovered character. Works for a
  // popup placed below the word as well as one flipped above it.
  const gapTop = Math.min(anchor.bottom, popup.bottom);
  const gapBottom = Math.max(anchor.top, popup.top);
  return inside(anchor.left, gapTop, anchor.right, gapBottom);
}
