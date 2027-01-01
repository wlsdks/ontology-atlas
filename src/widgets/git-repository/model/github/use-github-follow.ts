import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { GitGithubFollowRead } from "@/shared/contract/git-history";
import { followGithub } from "@/shared/lib/git/repository/github";
import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";

import { lastPush } from "../push-branch";

/** A wait is never shorter, should Rust name a time that is over, nor longer, for what is due can come sooner. */
const SOONEST_MS = 2_000;
const LATEST_MS = 60_000;

/**
 * While the page shows a repository whose switch is on, lets Rust ask GitHub what is due and tells `onAsked` of it.
 * A hidden window asks nothing, and looks as soon as it is seen again. Answers when the next request is due, while
 * that is known.
 */
export function useGithubFollow({ vaultPath, isOn, openRuns, onAsked, onOff }: {
  vaultPath: string | null;
  isOn: boolean;
  openRuns: ReadonlySet<string>;
  onAsked: (asked: Extract<GitGithubFollowRead, { kind: "asked" }>) => Promise<void>;
  /** The switch stands off after all: another window moved it, or origin is another one. */
  onOff: () => void;
}): string | null {
  const [{ atMs: pushedAtMs }] = lastPush.use(vaultPath ?? "");
  const [nextAt, setNextAt] = useState<string | null>(null);
  const ask = useEffectEvent((vault: string) => followGithub(vault, pushedAtMs === null ? null : Math.max(0, Math.round((Date.now() - pushedAtMs) / 1000)), [...openRuns]));
  const tell = useEffectEvent(onAsked);
  const tellOff = useEffectEvent(onOff);
  const lookNow = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!isOn || vaultPath === null) return undefined;
    let isOver = false;
    let isAsking = false;
    /** Something changed during a request, so what is due is judged again after it. */
    let isStale = false;
    let next: CancelDelay | undefined;
    const look = async () => {
      if (isOver || document.visibilityState === "hidden") return;
      if (isAsking) {
        isStale = true;
        return;
      }
      next?.();
      isAsking = true;
      const answer = await ask(vaultPath);
      if (!isOver && answer.kind === "asked") await tell(answer);
      isAsking = false;
      if (isOver) return;
      if (answer.kind === "off") {
        tellOff();
        return;
      }
      setNextAt("nextAt" in answer ? answer.nextAt : null);
      const wait = isStale ? 0 : "nextAt" in answer ? Date.parse(answer.nextAt) - Date.now() : LATEST_MS;
      isStale = false;
      next = pollAgain(() => void look(), Math.min(LATEST_MS, Math.max(SOONEST_MS, wait)));
    };
    const start = () => void look();
    lookNow.current = start;
    document.addEventListener("visibilitychange", start);
    start();
    return () => {
      isOver = true;
      lookNow.current = null;
      next?.();
      document.removeEventListener("visibilitychange", start);
      setNextAt(null);
    };
  }, [vaultPath, isOn]);
  const open = [...openRuns].join(" ");
  useEffect(() => lookNow.current?.(), [open, pushedAtMs]);
  return nextAt;
}
