/**
 * The root font size the reader's setting moves. The type ramp is in `rem` (`app/globals.css`), so
 * a length measured in pixels must be scaled by the root the page is using.
 */

/** 16 unless the reader changed it. */
export const DEFAULT_ROOT_FONT_PX = 16;

/** Read at every call: a font-size preference can change without a resize event. */
export function rootFontPx(): number {
  if (typeof document === "undefined") return DEFAULT_ROOT_FONT_PX;
  const parsed = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_ROOT_FONT_PX;
}
