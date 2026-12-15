import { BEAT } from '../preview-clock';
import { LANE_ROW_PX, barTopAt, type HarnessScene } from './harness-specimen';

/** The closest two visible paths may come: a row less a little, so lines never touch. */
export const TEXT_CLEARANCE_PX = LANE_ROW_PX - 4;

/**
 * Each path's text where it shows at `t`, and whether it shows: a row that never lifts from its write
 * on; a lifted row in the list until its lift has faded it (`--motion-fast`), then in its lane from
 * its landing. The specimen draws exactly these windows, so a test can hold the text apart.
 */
export function harnessTextsAt(scene: HarnessScene, t: number): { path: string; y: number }[] {
  return scene.rows.flatMap(row => {
    if (!row.lifts) return t > row.writeAt ? [{ path: row.path, y: row.laneY }] : [];
    const texts: { path: string; y: number }[] = [];
    if (t > row.writeAt && t < scene.liftAt + BEAT.fast) texts.push({ path: row.path, y: row.listY });
    if (t > row.landAt) texts.push({ path: row.path, y: row.laneY });
    return texts;
  });
}

/** Each bar's row top while it shows: from the lift until its fade-out (`--motion-fast` from its row's landing) ends. */
export function harnessBarsAt(scene: HarnessScene, t: number): { path: string; y: number }[] {
  return scene.rows.flatMap(row => (row.lifts && t >= scene.liftAt && t < row.landAt + BEAT.fast ? [{ path: row.path, y: barTopAt(row, t) }] : []));
}
