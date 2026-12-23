import { useCallback, useEffect, useEffectEvent, useRef } from "react";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { pollAgain } from "@/shared/lib/scheduling/delays";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

import { isOwnActRunning } from "./own-acts";
import { hasMoved, landFailure, landRead, layOver, NOTHING_READ, type ChangesRead, type RepositoryRead } from "./read-changes";
import { readRepository } from "./read-repository";
import { refreshChangedFileCount, useKnownChangedFileCount } from "./use-changed-file-count";

const isInFront = () => document.visibilityState === "visible" && document.hasFocus();

/** The bar's read of the same repository, not on the screen before `land`. */
export interface ReadBeside {
  land: () => void;
}

/**
 * The repository's changed files: read on arrival, on `refresh`, and again on the clock of `landRead`
 * while the window is in front. One read runs at a time, with the bar's own by `readBar` beside it, and
 * `layOver` says whether the files are shown; the bar never tells of another commit than they do. An
 * answer held for the pointer is shown when that leaves the list of `listRef`, but for the first one of
 * a visit. The clock leaves the bar out until something moved.
 */
export function useRepositoryChanges(vaultPath: string, readBar: () => Promise<ReadBeside>) {
  const [read, setRead] = useArrivalMemory<ChangesRead>(`${vaultPath}:git-changes`, NOTHING_READ);
  /** Read inside an answer, which may land before the last one was drawn. */
  const latest = useRef(read);
  const running = useRef<Promise<void> | null>(null);
  /** The one read that follows the one under way, for whatever happened since that began. */
  const following = useRef<Promise<void> | null>(null);
  const isOver = useRef(false);
  const held = useRef<{ files: RepositoryRead; bar: ReadBeside | null } | null>(null);
  /**
   * A person's own press moved the rows and no read that began after it has shown it. Coming here is
   * one: the rows kept from the last visit are old, wherever the pointer rests by then.
   */
  const hasActed = useRef(true);
  /** An act ended since the read under way began, so another follows before that settles. */
  const isOvertaken = useRef(false);
  const barRead = useLatestRef(readBar);
  const cancelNext = useRef<(() => void) | null>(null);

  const land = useCallback(
    (next: ChangesRead) => {
      latest.current = next;
      setRead(next);
    },
    [setRead],
  );

  /**
   * Answers whether to read again, with the bar: an act has overtaken the answer, or something moved and
   * only the files were asked for.
   */
  const readOnce = useCallback(
    async (withBar: boolean): Promise<boolean> => {
      const isAfterAct = hasActed.current;
      hasActed.current = false;
      isOvertaken.current = false;
      // The act may end while this read is under way, or begin.
      const wasOwnAct = isOwnActRunning(vaultPath);
      const failed = (error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return "failed" as const;
      };
      const [files, bar] = await Promise.all([readRepository(vaultPath).catch(failed), withBar ? barRead.current() : null]);
      if (isOvertaken.current) return true;
      if (files === null || files === "failed") {
        hasActed.current = isAfterAct;
        bar?.land();
        // Always a new object, so the clock below starts again after an answer that changed nothing.
        land(files === null ? { ...latest.current } : landFailure(latest.current));
        return false;
      }
      if (!withBar && hasMoved(latest.current.shown, files)) {
        hasActed.current = isAfterAct;
        return true;
      }
      const isOwnLock = wasOwnAct || isOwnActRunning(vaultPath);
      const { next, stands } = layOver(latest.current, files, Date.now(), { isOver: isOver.current, hasActed: isAfterAct, isOwnLock });
      // Beside older rows the bar may still show what a fetch brought, but no other commit or branch.
      const isBarFree = stands === "shown" || !hasMoved(latest.current.shown, files);
      if (isBarFree) bar?.land();
      held.current = stands === "held" ? { files, bar: isBarFree ? null : bar } : null;
      land(next);
      return false;
    },
    [vaultPath, land, barRead],
  );
  const start = useCallback(
    (withBar: boolean): Promise<void> => {
      const turn = async () => {
        for (let isAgain = true, isFirst = true; isAgain; isFirst = false) {
          isAgain = (await readOnce(withBar || !isFirst)) || isOvertaken.current;
        }
        running.current = null;
      };
      running.current = turn();
      return running.current;
    },
    [readOnce],
  );

  /**
   * Reads the files and the bar as they are from now on, and settles once that is on the screen, so what
   * an act came to is never said beside older rows. After an act it lands under the pointer too.
   */
  const refresh = useCallback(
    (isAfterAct = false): Promise<void> => {
      if (isAfterAct) hasActed.current = true;
      if (isAfterAct && running.current) {
        isOvertaken.current = true;
        return running.current;
      }
      if (following.current) return following.current;
      if (!running.current) return start(true);
      following.current = running.current.then(() => {
        following.current = null;
        return start(true);
      });
      return following.current;
    },
    [start],
  );

  /** Nothing is known to have happened, so a read under way is enough. */
  const look = useEffectEvent(() => {
    if (!running.current && !following.current) void start(false);
  });
  /** The pointer left the list, or cannot be told to rest on it. */
  const leave = useCallback(() => {
    isOver.current = false;
    if (!held.current) return;
    const { files, bar } = held.current;
    held.current = null;
    bar?.land();
    land({ ...landRead(latest.current, files, Date.now()), nextInMs: latest.current.nextInMs });
  }, [land]);
  useEffect(() => {
    look();
    const behind = () => {
      cancelNext.current?.();
      // Whoever comes back by the keyboard has no pointer to wait for; one that moves counts again.
      leave();
    };
    window.addEventListener("blur", behind);
    return () => {
      window.removeEventListener("blur", behind);
      cancelNext.current?.();
    };
  }, [vaultPath, leave]);

  useEffect(() => {
    if (!isInFront()) return undefined;
    const cancel = pollAgain(() => look(), read.nextInMs);
    cancelNext.current = cancel;
    return cancel;
  }, [read]);

  /** The bar and the rail count the same files: whoever learns first tells the other. */
  const known = useKnownChangedFileCount(vaultPath);
  const agree = useEffectEvent((learned: "bar" | "list") => {
    const total = read.shown?.total ?? null;
    if (known === null || total === null || known === total) return;
    if (learned === "bar") look();
    else void refreshChangedFileCount(vaultPath);
  });
  useEffect(() => agree("bar"), [known]);
  useEffect(() => agree("list"), [read]);

  /**
   * Set on the list itself. A list that goes from under the pointer sends no leave event. What waited goes
   * with it, files and bar together: another folder may be on the screen by now, and the next read has it.
   */
  const listRef = useCallback(
    (list: HTMLElement | null) => {
      if (!list) return undefined;
      const over = () => void (isOver.current = true);
      list.addEventListener("pointerenter", over);
      list.addEventListener("pointermove", over);
      list.addEventListener("pointerleave", leave);
      return () => {
        list.removeEventListener("pointerenter", over);
        list.removeEventListener("pointermove", over);
        list.removeEventListener("pointerleave", leave);
        isOver.current = false;
        held.current = null;
      };
    },
    [leave],
  );

  return { read, refresh, listRef };
}
