import { LINE_HEIGHT, linesHeight } from "@/shared/ui/changed-lines/lines-height";

import { isAwaited, isFolded, type LinesState } from "../model/file-lines";
import type { PaneFile } from "../model/pane-file";

export const FILE_HEADING_HEIGHT = 36;
/** From the box of one file to the next. */
export const FILE_GAP = 12;
/** The box's two borders, and with lines the room over and under them. */
const BORDERS = 2;
const AROUND_LINES = 12;
const SENTENCE_HEIGHT = 42;
/** Unchanged lines Git shows around one change. */
const AROUND_A_CHANGE = 6;

/** It shows its lines, or will once they are read. */
export function showsLines(file: PaneFile, state: LinesState): boolean {
  if (!file.hasLines || isFolded(file, state)) return false;
  const content = state.held.get(file.path)?.answer.content;
  return content === undefined ? isAwaited(file, state) : content.form === "lines" && content.lines.length > 0;
}

/** How high a file will stand in the pane, before it is laid out there. */
export function fileHeight(file: PaneFile, state: LinesState, columns: number, isPutAway = false): number {
  if (isPutAway) return FILE_HEADING_HEIGHT + BORDERS + FILE_GAP;
  // A conflict's height is known only once its sides are laid out.
  if (file.isGone || (file.conflict && !file.hasLines)) return FILE_HEADING_HEIGHT + BORDERS + FILE_GAP;
  if (!showsLines(file, state)) {
    const saysWhy = file.hasLines || file.isSecret || Boolean(file.row?.noTick) || Boolean(file.row?.submodule?.changedInside);
    return FILE_HEADING_HEIGHT + BORDERS + FILE_GAP + (saysWhy ? SENTENCE_HEIGHT : 0);
  }
  const frame = FILE_HEADING_HEIGHT + BORDERS + AROUND_LINES + FILE_GAP;
  const content = state.held.get(file.path)?.answer.content;
  if (content?.form === "lines") return frame + linesHeight(content.lines, columns);
  return frame + ((file.added ?? 0) + (file.removed ?? 0) + AROUND_A_CHANGE) * LINE_HEIGHT;
}
