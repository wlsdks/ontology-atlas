import { LINE_HEIGHT, linesHeight } from "@/shared/ui/changed-lines/lines-height";

import { isFolded, type LinesState } from "../model/file-lines";
import type { PaneFile } from "../model/pane-file";

/** A file's heading, and the ground between two files. */
export const FILE_HEADING_HEIGHT = 56;
export const FILE_GAP = 28;
const SENTENCE_HEIGHT = 36;
/** Unchanged lines Git shows around one change. */
const AROUND_A_CHANGE = 6;

/** How high a file will stand in the pane, before it is laid out there. */
export function fileHeight(file: PaneFile, state: LinesState, columns: number): number {
  const frame = FILE_HEADING_HEIGHT + FILE_GAP;
  if (!file.hasLines) return frame + (file.isSecret || file.row?.noTick ? SENTENCE_HEIGHT : 0);
  if (isFolded(file, state)) return frame + SENTENCE_HEIGHT;
  const content = state.held.get(file.path)?.answer.content;
  if (content?.form === "lines" && content.lines.length > 0) return frame + linesHeight(content.lines, columns);
  if (content) return frame + SENTENCE_HEIGHT;
  return frame + ((file.added ?? 0) + (file.removed ?? 0) + AROUND_A_CHANGE) * LINE_HEIGHT;
}
