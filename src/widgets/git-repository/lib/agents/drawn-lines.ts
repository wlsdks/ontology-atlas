import type { Row, Shows } from "@/shared/contract/agent-changes";
import { spelledOut } from "@/shared/lib/agent-chat/spelled-out";
import type { ChangedLine } from "@/shared/ui/changed-lines/changed-lines";

const AROUND = 3;
const GAP: ChangedLine = { kind: "gap", old: null, new: null, pieces: [] };

const isNear = (rows: readonly Row[], at: number): boolean => rows.slice(Math.max(0, at - AROUND), at + AROUND + 1).some((row) => row.kind === "line" && row.line.change !== "same");

/** The changed lines with three unchanged ones around them. Of what is no text, `null`. */
export function drawnLines(shows: Shows): ChangedLine[] | null {
  if (shows.kind !== "rows") return null;
  const lines: ChangedLine[] = [];
  shows.rows.forEach((row, at) => {
    if (row.kind === "gap" || !isNear(shows.rows, at)) {
      if (lines.length > 0 && lines.at(-1) !== GAP) lines.push(GAP);
      return;
    }
    const { change, before, after, text, cut } = row.line;
    lines.push({ kind: change, old: before, new: after, pieces: [{ text: spelledOut(text) + (cut === null ? "" : "…"), marked: false }] });
  });
  return lines.at(-1) === GAP ? lines.slice(0, -1) : lines;
}
