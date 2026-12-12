/**
 * The reading measure as a number for three consumers that cannot read the CSS token: the popout
 * window (an inlined stylesheet outside the app's cascade), the image `sizes=` hint (parsed at
 * build time) and the outline-rail fit (arithmetic). Each follows text zoom; the `_PX` values
 * are the default-root numbers.
 */

/**
 * Mirrors `--measure-prose-steps`; change both together. Calibrated by rendering so authored prose
 * runs at most 80 characters a line (`tokens.css` gives the measurement).
 */
export const PROSE_MEASURE_STEPS = 55;

/**
 * The measure no longer widens on wide screens: 78 steps ran 112 characters a line. Equal to
 * `PROSE_MEASURE_STEPS` so the popout's wide rule draws the same column; delete both names with it.
 */
export const PROSE_MEASURE_STEPS_WIDE = PROSE_MEASURE_STEPS;

/** Where the measure once widened; `base-responsive.css` no longer has that band. */
export const WIDE_READING_MIN_VIEWPORT_PX = 1536;

/**
 * Advance of `0` in Pretendard Variable, in `em`, measured in the built export.
 * Mirrors `--measure-zero-advance`: `ch` is font-relative and a box cannot be.
 */
export const PROSE_ZERO_ADVANCE_EM = 0.5957;

/** `--text-reading` at the default root; on screen call `docColumnPxAtRoot` with the live root. */
export const DOC_BODY_FONT_PX = 16;

/** The side inset a document column pairs with (`px-6 md:px-10` at md and above). */
export const DOC_COLUMN_GUTTER_PX = 40;

/** The measure in rem (55 × 0.5957), for consumers that can express a length in `rem`. */
export const PROSE_MEASURE_REM = PROSE_MEASURE_STEPS * PROSE_ZERO_ADVANCE_EM;

export const PROSE_MEASURE_WIDE_REM = PROSE_MEASURE_STEPS_WIDE * PROSE_ZERO_ADVANCE_EM;

/**
 * Not exported: gates assert the line cap as a ratio, because `1ch` depends on the rendering
 * face and a pinned pixel would be a font assertion.
 */
function proseMeasurePxAtRoot(rootFontPx: number): number {
  return PROSE_MEASURE_REM * rootFontPx;
}

/** The measure at that root plus one absolute gutter each side. */
export function docColumnPxAtRoot(rootFontPx: number): number {
  return proseMeasurePxAtRoot(rootFontPx) + 2 * DOC_COLUMN_GUTTER_PX;
}

export const DOC_COLUMN_PX = docColumnPxAtRoot(DOC_BODY_FONT_PX);
