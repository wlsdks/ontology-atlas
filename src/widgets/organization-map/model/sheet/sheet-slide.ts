import { gutterOf, type FittedSheet } from './sheet-size';
import type { SheetPlaces } from './sheet-places';

/** The least width of what opens beside a sheet too narrow to keep it standing. */
const PLACE_LEAST = 300;

export interface SheetSlide {
  /** Whole columns the sheet moves to the left. */
  columns: number;
  /** Whole columns in view. */
  seen: number;
  /** What is left of the sheet to see, and of the frame for what opened. */
  viewWidth: number;
  placeWidth: number;
}

/**
 * How a narrow sheet makes room: as many whole columns as leave `PLACE_LEAST`, moved as little as
 * brings `wanted` in view, each as long as those before it stay. O(wanted).
 */
export function slideSheet(places: SheetPlaces, { step }: FittedSheet, frameWidth: number, scale: number, wanted: readonly string[]): SheetSlide {
  const gutter = gutterOf(step);
  const left = step.margin + step.pad;
  const room = frameWidth - step.margin - PLACE_LEAST * scale;
  const seen = Math.max(1, Math.min(places.columns, Math.floor((room - left + gutter / 2) / places.columnStep)));
  let least = 0;
  let most = places.columns - seen;
  for (const slug of wanted) {
    const unit = places.units.get(slug);
    if (!unit) continue;
    const from = Math.max(least, unit.column - seen + 1);
    const to = Math.min(most, unit.column);
    if (from <= to) [least, most] = [from, to];
  }
  const viewWidth = left + seen * places.columnStep - gutter / 2;
  return { columns: least, seen, viewWidth, placeWidth: frameWidth - step.margin - viewWidth };
}
