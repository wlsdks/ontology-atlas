import { useCallback, useEffect, useRef, useState } from "react";

import { gitConflictLines, type GitConflictLines } from "@/shared/lib/git/repository/merge";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { showsText } from "./conflicts";
import type { PaneFile } from "./pane-file";

export interface HeldConflict {
  /** The file's state in the list when they were asked for, and when that list was read. */
  stamp: string;
  listReadAtMs: number;
  /** `null` when they could not be read. */
  answer: GitConflictLines | null;
}

/** They could not be read, as right after a pull that stopped, and the list was read again since. */
const isToBeTriedAgain = ({ answer, listReadAtMs }: HeldConflict, lastReadAtMs: number) =>
  (answer === null || (answer.form === "none" && answer.why === "unreadable")) && listReadAtMs !== lastReadAtMs;

/**
 * The sides of the conflicts near the screen, one call at a time. A file saved in an editor is read
 * again by itself: nothing is committed as it was shown here, so the last text is the right one.
 */
export function useConflictLines(vaultPath: string, listReadAtMs: number) {
  const [near, setNear] = useState<readonly PaneFile[]>([]);
  const [held, setHeld] = useState<ReadonlyMap<string, HeldConflict>>(() => new Map());
  const isAsking = useRef(false);

  useEffect(() => {
    if (isAsking.current) return;
    const isWanted = ({ conflict }: PaneFile) => {
      if (!conflict || !showsText(conflict)) return false;
      const lines = held.get(conflict.path);
      return lines?.stamp !== conflict.stamp || isToBeTriedAgain(lines, listReadAtMs);
    };
    const wanted = near.find(isWanted)?.conflict;
    if (!wanted) return;
    isAsking.current = true;
    const land = (answer: GitConflictLines | null) => {
      isAsking.current = false;
      setHeld((before) => new Map(before).set(wanted.path, { stamp: wanted.stamp, listReadAtMs, answer }));
    };
    gitConflictLines(vaultPath, wanted.path).then(land, (error: unknown) => {
      reportWebviewError("unhandledrejection", error);
      land(null);
    });
  }, [vaultPath, near, held, listReadAtMs]);

  const renew = useCallback((path: string) => setHeld((before) => new Map([...before].filter(([each]) => each !== path))), []);
  const askNear = useCallback((files: readonly PaneFile[]) => setNear(files), []);
  return { held, askNear, renew };
}
