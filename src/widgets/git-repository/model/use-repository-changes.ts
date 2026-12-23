import { useCallback, useEffect, useEffectEvent, useRef } from "react";

import { gitRepositoryChanges } from "@/shared/lib/git/repository/changes";
import { gitStopped } from "@/shared/lib/git/repository/merge";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { pollAgain } from "@/shared/lib/scheduling/delays";

import { isOwnActRunning } from "./own-acts";
import { landFailure, landRead, movesRows, NOTHING_READ, type ChangesRead, type RepositoryRead } from "./read-changes";
import { refreshChangedFileCount, useKnownChangedFileCount } from "./use-changed-file-count";

const isInFront = () => document.visibilityState === "visible" && document.hasFocus();

/**
 * The repository's changed files: read on arrival, on focus, on `refresh` after an act, and again on
 * the clock of `landRead` while the window is in front. An answer that would move the rows under a
 * pointer waits until it leaves the list of `listRef`, but for the first one of a visit.
 */
export function useRepositoryChanges(vaultPath: string) {
  const [read, setRead] = useArrivalMemory<ChangesRead>(`${vaultPath}:git-changes`, NOTHING_READ);
  /** Read inside an answer, which may land before the last one was drawn. */
  const latest = useRef(read);
  /** Reads overlap and Git answers in any order: only the newest may land. */
  const asked = useRef(0);
  const newest = useRef(Promise.resolve());
  const isOver = useRef(false);
  /**
   * A person's own press moved the rows and no read has shown it yet, whichever read comes to do so.
   * Coming here is one: the rows kept from the last visit are old, wherever the pointer rests by then.
   */
  const hasActed = useRef(true);
  const held = useRef<RepositoryRead | null>(null);
  const cancelNext = useRef<(() => void) | null>(null);

  const land = useCallback(
    (next: ChangesRead) => {
      latest.current = next;
      setRead(next);
    },
    [setRead],
  );

  const ask = useCallback(async (): Promise<void> => {
    asked.current += 1;
    const mine = asked.current;
    cancelNext.current?.();
    let next = latest.current;
    // The act may end while this read is under way, or begin.
    const wasOwnAct = isOwnActRunning(vaultPath);
    try {
      const files = await gitRepositoryChanges(vaultPath);
      // Read with the files every time, so nothing here remembers a merge as ready.
      const answer = files && { ...files, stopped: files.operation === null ? null : await gitStopped(vaultPath) };
      if (mine !== asked.current) return newest.current;
      if (answer) {
        next = landRead(latest.current, answer, Date.now(), wasOwnAct || isOwnActRunning(vaultPath));
        held.current = null;
        if (isOver.current && !hasActed.current && next.shown && movesRows(latest.current.shown, next.shown)) {
          held.current = next.shown;
          next = { ...latest.current, nextInMs: next.nextInMs };
        } else if (next.shown === answer) hasActed.current = false;
      }
    } catch (error) {
      if (mine !== asked.current) return newest.current;
      reportWebviewError("unhandledrejection", error);
      next = landFailure(latest.current);
    }
    // Always a new object, so the clock below starts again after an answer that changed nothing.
    land({ ...next });
  }, [vaultPath, land]);

  /**
   * `afterAnAct` lands under the pointer too: the person's own press moved these rows. Settles once the
   * newest read has landed, so what an act came to is never said beside older rows.
   */
  const refresh = useCallback((afterAnAct = false): Promise<void> => {
    if (afterAnAct) hasActed.current = true;
    newest.current = ask();
    return newest.current;
  }, [ask]);

  const readNow = useEffectEvent(() => void refresh());
  useEffect(() => {
    readNow();
    const inFront = () => readNow();
    const behind = () => cancelNext.current?.();
    window.addEventListener("focus", inFront);
    window.addEventListener("blur", behind);
    return () => {
      window.removeEventListener("focus", inFront);
      window.removeEventListener("blur", behind);
      behind();
      // An answer still on its way belongs to a screen that is gone.
      asked.current += 1;
      newest.current = Promise.resolve();
    };
  }, [vaultPath]);

  useEffect(() => {
    if (!isInFront()) return undefined;
    const cancel = pollAgain(() => readNow(), read.nextInMs);
    cancelNext.current = cancel;
    return cancel;
  }, [read]);

  /** The bar and the rail count the same files: whoever learns first tells the other. */
  const known = useKnownChangedFileCount(vaultPath);
  const total = read.shown?.total ?? null;
  const agree = useEffectEvent((learned: "bar" | "list") => {
    if (known === null || total === null || known === total) return;
    if (learned === "bar") void refresh();
    else void refreshChangedFileCount(vaultPath);
  });
  useEffect(() => agree("bar"), [known]);
  useEffect(() => agree("list"), [total]);

  /** Set on the list itself. A list that goes from under the pointer sends no leave event, so its going counts as one. */
  const listRef = useCallback(
    (list: HTMLElement | null) => {
      if (!list) return undefined;
      const enter = () => void (isOver.current = true);
      const leave = () => {
        isOver.current = false;
        const waiting = held.current;
        if (!waiting) return;
        held.current = null;
        land({ ...landRead(latest.current, waiting, Date.now()), nextInMs: latest.current.nextInMs });
      };
      list.addEventListener("pointerenter", enter);
      list.addEventListener("pointerleave", leave);
      return () => {
        list.removeEventListener("pointerenter", enter);
        list.removeEventListener("pointerleave", leave);
        isOver.current = false;
        held.current = null;
      };
    },
    [land],
  );

  return { read, refresh, listRef };
}
