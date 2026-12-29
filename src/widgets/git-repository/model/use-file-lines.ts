import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { gitFileLines, type GitFileLines } from "@/shared/lib/git/repository/changes";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";

import { filesToAsk, isUnread, type HeldLines, type LinesState } from "./file-lines";
import type { PaneFile } from "./pane-file";
import { forgetRead, readFiles } from "./read-files";

/** What a past commit holds does not change, so nothing is kept of having read it. */
const NONE_SEEN: LinesState["seen"] = new Map();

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
  const [{ files }, changeRead] = readFiles.use(vaultPath);
  const seen = commit === null ? files : NONE_SEEN;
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
          const isRead = answers?.some((answer) => answer.path === path && !isUnread(answer)) === true;
          if (isRead && commit === null) forgetRead(vaultPath, (each) => each === path);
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
  /** The lines of `paths` stand on the screen. A file read before keeps the state it was read in. */
  const markSeen = useCallback(
    (paths: readonly string[]) => {
      if (commit !== null) return;
      const { files: before, endedAtMs } = readFiles.of(vaultPath);
      const read = paths.flatMap((path) => {
        const lines = held.get(path);
        const isOver = lines !== undefined && lines.landedAtMs < (endedAtMs.get(path) ?? 0);
        return !before.has(path) && lines?.answer.stamp && !isOver ? [[path, { stamp: lines.answer.stamp, landedAtMs: lines.landedAtMs }] as const] : [];
      });
      if (read.length > 0) changeRead({ files: new Map([...before, ...read]) });
    },
    [vaultPath, commit, held, changeRead],
  );

  /**
   * After the list was read. Drops the lines of files that left it: one that is changed again later has
   * nothing old on the screen. The state it was read in stays, or a commit would take its new text unsaid.
   * Lines that could not be read go too and are asked for again: a file asked for while it was away has some.
   */
  const keepListed = useCallback((paths: ReadonlySet<string>) => {
    const isGone = (path: string) => !paths.has(path);
    setHeld((before) => {
      const kept = [...before].filter(([path, { answer }]) => !isGone(path) && !isUnread(answer));
      return kept.length < before.size ? new Map(kept) : before;
    });
    setOpened((before) => ([...before].some(isGone) ? new Set([...before].filter((path) => paths.has(path))) : before));
  }, []);

  const askNear = useCallback((files: readonly PaneFile[]) => setNear(files), []);
  return { state, askNear, open, renew, markSeen, keepListed };
}

export type FileLines = ReturnType<typeof useFileLines>;
