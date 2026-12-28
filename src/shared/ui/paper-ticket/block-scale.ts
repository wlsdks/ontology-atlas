/** What a place asks of the scale: its files, and the lines changed in all of them. */
export interface PlaceSize {
  files: number;
  lines: number;
}

export interface BlockScale {
  /** The width of one changed line as a share of the column, in percent; 0 leaves every block at its smallest. */
  sharePercent: number;
  isSmall: boolean;
}

/** The narrowest column the blocks are ever given, which the formula counts in. */
const COLUMN_PX = 300;
/** A block at its smallest with the gap after it. */
const PITCH_PX = { normal: 17, small: 11 } as const;
/** Past this many files in one place blocks shrink, so that one place does not fill the page. */
const SMALL_PAST_FILES = 45;
const ONE_ROW_UP_TO_FILES = 12;
/** Blocks wrap by whole blocks, so a row is never quite full. */
const FILLED_PERCENT = 95;

/**
 * One scale for a whole ticket, so that a length means the same in every place: the largest at which each
 * place still fits its rows. O(places).
 */
export function blockScale(places: readonly PlaceSize[]): BlockScale {
  const isSmall = places.some(({ files }) => files > SMALL_PAST_FILES);
  const pitchPx = isSmall ? PITCH_PX.small : PITCH_PX.normal;
  const shares = places
    .filter(({ lines }) => lines > 0)
    .map(({ files, lines }) => {
      const rows = isSmall ? 6 : files > ONE_ROW_UP_TO_FILES ? 3 : 1;
      return ((rows - (files * pitchPx) / COLUMN_PX) * FILLED_PERCENT) / lines;
    });
  return { sharePercent: Math.max(0, Math.min(1, ...shares)), isSmall };
}
