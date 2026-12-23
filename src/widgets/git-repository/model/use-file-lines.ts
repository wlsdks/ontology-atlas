import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { gitFileLines, type GitFileLines } from "@/shared/lib/git/repository/changes";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { filesToAsk, type HeldLines, type LinesState } from "./file-lines";
import type { PaneFile } from "./pane-file";

const without = (set: ReadonlySet<string>, path: string) => new Set([...set].filter((each) => each !== path));

const unread = (path: string): GitFileLines => ({
  path, stamp: null, changed: null, shown: 0, content: { form: "none", why: "unreadable" },
});

/**
 * The lines of the files near the screen, of `commit` or uncommitted. One call runs at a time, so a fast
 * scroll asks for where it ends and not for all it passed.
 */
export function useFileLines(vaultPath: string, commit: string | null, listReadAtMs: number) {
  const [near, setNear] = useState<readonly PaneFile[]>([]);
  const [held, setHeld] = useState<ReadonlyMap<string, HeldLines>>(() => new Map());
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const isAsking = useRef(false);

  const state: LinesState = useMemo(() => ({ held, opened, seen, listReadAtMs }), [held, opened, seen, listReadAtMs]);

  const land = useCallback((asked: readonly string[], answers: readonly GitFileLines[]) => {
    const landedAtMs = Date.now();
    const byPath = new Map(answers.map((answer) => [answer.path, answer]));
    setHeld((before) => {
      const next = new Map(before);
      for (const path of asked) next.set(path, { answer: byPath.get(path) ?? unread(path), landedAtMs });
      return next;
    });
  }, []);

  useEffect(() => {
    if (isAsking.current) return;
    const asked = filesToAsk(near, state);
    if (asked.length === 0) return;
    isAsking.current = true;
    // Landing draws again, which comes back here for whatever is near by then.
    const answered = (answers: readonly GitFileLines[]) => {
      isAsking.current = false;
      land(asked, answers);
    };
    gitFileLines(vaultPath, { commit, paths: asked, open: asked.filter((path) => state.opened.has(path)) }).then(
      (answers) => answered(answers ?? []),
      (error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        answered([]);
      },
    );
  }, [vaultPath, commit, near, state, land]);

  const open = useCallback((path: string) => setOpened((before) => new Set(before).add(path)), []);
  /** Reads the file's lines again, whatever state they are in; until they land the old ones stand. */
  const renew = useCallback(
    (path: string) => {
      gitFileLines(vaultPath, { commit, paths: [path], open: [path].filter((each) => opened.has(each)) }).then(
        (answers) => {
          setSeen((before) => without(before, path));
          land([path], answers ?? []);
        },
        (error: unknown) => {
          reportWebviewError("unhandledrejection", error);
          land([path], []);
        },
      );
    },
    [vaultPath, commit, opened, land],
  );
  const markSeen = useCallback((paths: readonly string[]) => {
    setSeen((before) => (paths.every((path) => before.has(path)) ? before : new Set([...before, ...paths])));
  }, []);

  /** Drops the lines of files that left the list: one that is changed again later has nothing old on the screen. */
  const keepListed = useCallback((paths: ReadonlySet<string>) => {
    const isGone = (path: string) => !paths.has(path);
    setHeld((before) => ([...before.keys()].some(isGone) ? new Map([...before].filter(([path]) => paths.has(path))) : before));
    const kept = (before: ReadonlySet<string>) => ([...before].some(isGone) ? new Set([...before].filter((path) => paths.has(path))) : before);
    setSeen(kept);
    setOpened(kept);
  }, []);

  const askNear = useCallback((files: readonly PaneFile[]) => setNear(files), []);
  return { state, askNear, open, renew, markSeen, keepListed };
}

export type FileLines = ReturnType<typeof useFileLines>;
