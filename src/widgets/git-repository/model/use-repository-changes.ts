import { useCallback, useEffect, useEffectEvent, useRef } from "react";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { pollAgain } from "@/shared/lib/scheduling/delays";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

import { isOwnActRunning } from "./own-acts";
import { landFailure, landRead, movesRows, NOTHING_READ, type ChangesRead, type RepositoryRead } from "./read-changes";
import { readRepository } from "./read-repository";
import { refreshChangedFileCount, useKnownChangedFileCount } from "./use-changed-file-count";

const isInFront = () => document.visibilityState === "visible" && document.hasFocus();

/** The bar's read of the same repository, not on the screen before `land`. */
export interface ReadBeside {
  land: () => void;
}

/** Another commit, branch or unfinished act: the bar says these too. */
const hasMoved = (before: RepositoryRead | null, after: RepositoryRead | null) =>
  before !== null && after !== null && (before.head !== after.head || before.branch !== after.branch || before.operation !== after.operation);

/**
 * The repository's changed files: read on arrival, on `refresh`, and again on the clock of `landRead`
 * while the window is in front. An answer that would move the rows under a pointer waits until it
 * leaves the list of `listRef`, but for the first one of a visit.
 *
 * Bar and files tell of one moment. A read of the bar given to `refresh` is shown when the files are.
 * Files that moved by themselves have the bar read by `readBar` first, and where they wait, so does it.
 */
export function useRepositoryChanges(vaultPath: string, readBar: () => Promise<ReadBeside>) {
  const [read, setRead] = useArrivalMemory<ChangesRead>(`${vaultPath}:git-changes`, NOTHING_READ);
  /** Read inside an answer, which may land before the last one was drawn. */
  const latest = useRef(read);
  /** Reads overlap and Git answers in any order: only the newest may land. */
  const asked = useRef(0);
  /** The reads asked for before this visit. */
  const askedBefore = useRef(0);
  const newest = useRef(Promise.resolve());
  const isOver = useRef(false);
  /**
   * A person's own press moved the rows and no read has shown it yet, whichever read comes to do so.
   * Coming here is one: the rows kept from the last visit are old, wherever the pointer rests by then.
   */
  const hasActed = useRef(true);
  const held = useRef<RepositoryRead | null>(null);
  /** The bar's read that waits for these files, whichever read of them lands. */
  const beside = useRef<Promise<ReadBeside> | null>(null);
  const barRead = useLatestRef(readBar);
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
    // The act may end while this read is under way, or begin.
    const wasOwnAct = isOwnActRunning(vaultPath);
    const answer = await readRepository(vaultPath).catch((error: unknown) => ({ error }));
    if (mine !== asked.current) return newest.current;
    if (answer && "error" in answer) reportWebviewError("unhandledrejection", answer.error);
    const isOwnLock = wasOwnAct || isOwnActRunning(vaultPath);
    const files = answer && !("error" in answer) ? answer : null;
    const landing = () => {
      if (!answer) return latest.current;
      if (!files) return landFailure(latest.current);
      return landRead(latest.current, files, Date.now(), { isOwnLock, hasActed: hasActed.current });
    };
    const waitsForPointer = ({ shown }: ChangesRead) => isOver.current && !hasActed.current && shown !== null && movesRows(latest.current.shown, shown);
    /** The older files stay, so a bar that tells of the newer ones has to wait with them. */
    const keepsBar = () => {
      const next = landing();
      return hasMoved(latest.current.shown, files) && (next.shown !== files || waitsForPointer(next));
    };
    if (hasMoved(latest.current.shown, files) && !keepsBar()) beside.current ??= barRead.current();
    const bar = await beside.current;
    if (mine !== asked.current) return newest.current;
    beside.current = null;
    if (!keepsBar()) bar?.land();
    let next = landing();
    if (files) {
      held.current = null;
      if (waitsForPointer(next)) {
        held.current = next.shown;
        next = { ...latest.current, nextInMs: next.nextInMs };
      } else if (next.shown === files) hasActed.current = false;
    }
    // Always a new object, so the clock below starts again after an answer that changed nothing.
    land({ ...next });
  }, [vaultPath, land, barRead]);

  /**
   * After an act this lands under the pointer too, for the person's own press moved these rows. Settles
   * once the newest read has landed, so what an act came to is never said beside older rows.
   */
  const refresh = useCallback((bar?: Promise<ReadBeside>, isAfterAct = false): Promise<void> => {
    if (isAfterAct) hasActed.current = true;
    if (bar) beside.current = bar;
    newest.current = ask();
    return newest.current;
  }, [ask]);

  const readNow = useEffectEvent(() => void refresh());
  useEffect(() => {
    // A page that arrived in this same moment has asked for the files already.
    if (asked.current === askedBefore.current) readNow();
    const behind = () => cancelNext.current?.();
    window.addEventListener("blur", behind);
    return () => {
      window.removeEventListener("blur", behind);
      behind();
      // An answer still on its way belongs to a screen that is gone.
      asked.current += 1;
      askedBefore.current = asked.current;
      newest.current = Promise.resolve();
      // The bar outlives the list and no longer waits for it.
      void beside.current?.then((bar) => bar.land());
      beside.current = null;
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
        const show = () => {
          held.current = null;
          land({ ...landRead(latest.current, waiting, Date.now()), nextInMs: latest.current.nextInMs });
        };
        if (!hasMoved(latest.current.shown, waiting)) return show();
        beside.current ??= barRead.current();
        void beside.current.then((bar) => {
          // The pointer is back, or a newer read has landed.
          if (isOver.current || held.current !== waiting) return;
          beside.current = null;
          bar.land();
          show();
        });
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
    [land, barRead],
  );

  return { read, refresh, listRef };
}
