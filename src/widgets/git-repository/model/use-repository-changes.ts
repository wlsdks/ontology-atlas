import { useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";

import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useFilePulseEnabled } from "@/shared/lib/preferences/work-status-preferences";
import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { readDue, type LastRead, type WorktreeNow } from "@/shared/lib/work-status/read-when-changed";
import { setFilePulseRead } from "@/shared/lib/work-status/tauri-work-status";
import { createWatchTrust } from "@/shared/lib/work-status/watch-trust";

import { isOwnActRunning } from "./own-acts";
import { createOpenWorktreeLook, LOOK_MS, UNTOLD } from "./open-worktree-look";
import { hasMoved, isSettled, landFailure, landRead, layOver, NOTHING_READ, type ChangesRead, type RepositoryRead } from "./read-changes";
import { readRepository } from "./read-repository";
import { refreshChangedFileCount, useKnownChangedFileCount } from "./use-changed-file-count";

/** Beside a terminal in front it is still looked at; once other windows hide all of it the page calls itself hidden. */
const isInSight = () => document.visibilityState === "visible";

/** The bar's read of the same repository, not on the screen before `land`. */
export interface ReadBeside {
  land: () => void;
}

export type RepositoryChanges = ReturnType<typeof useRepositoryChanges>;

/**
 * The repository's changed files: read on arrival, on `refresh`, and while the window is in front again
 * when the worktree changed (`readDue`), or on the clock of `landRead` where nothing tells of a change. One read runs at a time, with the bar's own by `readBar` beside it, and
 * `layOver` says whether the files are shown; the bar never tells of another commit than they do. An
 * answer held for the pointer is shown when that leaves the list of `listRef`, but for the first one of
 * a visit. The clock leaves the bar out until something moved; a moved stamp brings it, since a push made
 * elsewhere moves no file.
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
  /** What a read has to wait for before it is shown: the words of the act it follows are still to be read. */
  const showsAfter = useRef<Promise<void> | null>(null);
  const barRead = useLatestRef(readBar);
  const cancelNext = useRef<CancelDelay | null>(null);
  const isPulseOn = useFilePulseEnabled();
  const worktree = useMemo(() => createOpenWorktreeLook(vaultPath, isPulseOn), [vaultPath, isPulseOn]);
  const trust = useMemo(() => createWatchTrust(vaultPath), [vaultPath]);
  const lastRead = useRef<LastRead>({ atMs: 0, stamp: null });
  /** The stamp from before the read whose bar is shown; `null` when none was known, so the next look has it read. */
  const barStamp = useRef<string | null>(null);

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
      lastRead.current = { atMs: Date.now(), stamp: worktree.known().stamp ?? null };
      // The act may end while this read is under way, or begin.
      const wasOwnAct = isOwnActRunning(vaultPath);
      const failed = (error: unknown) => {
        reportWebviewError("unhandledrejection", error);
        return "failed" as const;
      };
      const { stamp } = lastRead.current;
      const readBeside = async (): Promise<ReadBeside> => {
        const beside = await barRead.current();
        const landBar = () => {
          beside.land();
          barStamp.current = stamp;
        };
        return { land: landBar };
      };
      const [files, bar] = await Promise.all([readRepository(vaultPath).catch(failed), withBar ? readBeside() : null]);
      // One that an act has overtaken is read again now, and the wait is that read's.
      if (isOvertaken.current) return true;
      await showsAfter.current;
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
      trust.found(vaultPath, { ...lastRead.current, files: JSON.stringify(files.rows) }, worktree.known().watchedSinceMs);
      const isOwnLock = wasOwnAct || isOwnActRunning(vaultPath);
      const { next, stands } = layOver(latest.current, files, Date.now(), { isOver: isOver.current, hasActed: isAfterAct, isOwnLock });
      // Beside older rows the bar may still show what a fetch brought, but no other commit or branch.
      const isBarFree = stands === "shown" || !hasMoved(latest.current.shown, files);
      if (isBarFree) bar?.land();
      held.current = stands === "held" ? { files, bar: isBarFree ? null : bar } : null;
      land(next);
      return false;
    },
    [vaultPath, land, barRead, worktree, trust],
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
   * an act came to is never said beside older rows. After an act it lands under the pointer too, and
   * `notBefore` that has settled.
   */
  const refresh = useCallback(
    (isAfterAct = false, notBefore?: Promise<void>): Promise<void> => {
      if (isAfterAct) hasActed.current = true;
      if (notBefore) showsAfter.current = notBefore;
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
  const look = useEffectEvent((withBar = false) => {
    if (!running.current && !following.current) void start(withBar);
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
    const onVisibility = () => {
      if (isInSight()) {
        look(true);
        return;
      }
      cancelNext.current?.();
      worktree.rest();
      leave();
    };
    document.addEventListener("visibilitychange", onVisibility);
    // Whoever comes back by the keyboard has no pointer to wait for; one that moves counts again.
    window.addEventListener("blur", leave);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leave);
      cancelNext.current?.();
      worktree.rest();
    };
  }, [vaultPath, leave, worktree]);
  useEffect(() => {
    if (!isPulseOn) void setFilePulseRead(false);
  }, [isPulseOn]);

  /** Asks whether the worktree changed until it is due to be read; the read lands and this starts anew. */
  const lookUntilDue = useEffectEvent((settled: ChangesRead): CancelDelay => {
    const paceMs = settled.nextInMs + (settled.shown?.tookMs ?? 0);
    let isLeft = false;
    let next: CancelDelay | undefined;
    const askIn = (ms: number) => {
      next = pollAgain(() => void ask(), ms);
    };
    const ask = async () => {
      const now = trust.weigh(vaultPath, await worktree.look(), Date.now());
      if (isLeft) return;
      const isBarOld = now.stamp !== undefined && now.stamp !== barStamp.current;
      // The files may have been read alone since a push, so the older of the two reads says what is due.
      const last = { atMs: lastRead.current.atMs, stamp: barStamp.current };
      if (readDue(last, now, paceMs, Date.now(), paceMs) !== null) look(isBarOld);
      askIn(untilNext(now));
    };
    const untilNext = (told: WorktreeNow) =>
      told.watchedSinceMs === null ? Math.max(LOOK_MS, lastRead.current.atMs + paceMs - Date.now()) : LOOK_MS;
    const told = worktree.known();
    askIn(told === UNTOLD ? 0 : untilNext(told));
    return () => {
      isLeft = true;
      next?.();
    };
  });
  useEffect(() => {
    if (!isInSight()) return undefined;
    const cancel = isSettled(read) ? lookUntilDue(read) : pollAgain(() => look(), read.nextInMs);
    cancelNext.current = cancel;
    return cancel;
  }, [read, worktree]);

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
