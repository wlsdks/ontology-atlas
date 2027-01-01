import { useEffect, useEffectEvent } from "react";

import type { GitGithubFollowRead } from "@/shared/contract/git-history";
import { followGithub } from "@/shared/lib/git/repository/github";
import { pollAgain, type CancelDelay } from "@/shared/lib/scheduling/delays";

import { lastPush } from "../push-branch";

/** A wait is never shorter, should Rust name a time that is over, nor longer, for what is due can come sooner. */
const SOONEST_MS = 2_000;
const LATEST_MS = 60_000;

/**
 * While the page shows a repository whose switch is on, lets Rust ask GitHub what is due and tells `onAsked` of it.
 * A hidden window asks nothing, and looks as soon as it is seen again.
 */
export function useGithubFollow({ vaultPath, isOn, openRuns, onAsked }: {
  vaultPath: string | null;
  isOn: boolean;
  openRuns: ReadonlySet<string>;
  onAsked: (asked: Extract<GitGithubFollowRead, { kind: "asked" }>) => Promise<void>;
}) {
  const [{ atMs: pushedAtMs }] = lastPush.use(vaultPath ?? "");
  const ask = useEffectEvent((vault: string) => followGithub(vault, pushedAtMs === null ? null : Math.max(0, Math.round((Date.now() - pushedAtMs) / 1000)), [...openRuns]));
  const tell = useEffectEvent(onAsked);
  const open = [...openRuns].join(" ");
  useEffect(() => {
    if (!isOn || vaultPath === null) return undefined;
    let isOver = false;
    let isAsking = false;
    let next: CancelDelay | undefined;
    const look = async () => {
      if (isOver || isAsking || document.visibilityState === "hidden") return;
      next?.();
      isAsking = true;
      const answer = await ask(vaultPath);
      if (!isOver && answer.kind === "asked") await tell(answer);
      isAsking = false;
      if (isOver || answer.kind === "off") return;
      const wait = !("nextAt" in answer) ? LATEST_MS : Date.parse(answer.nextAt) - Date.now();
      next = pollAgain(() => void look(), Math.min(LATEST_MS, Math.max(SOONEST_MS, wait)));
    };
    const onSeen = () => void look();
    document.addEventListener("visibilitychange", onSeen);
    void look();
    return () => {
      isOver = true;
      next?.();
      document.removeEventListener("visibilitychange", onSeen);
    };
  }, [vaultPath, isOn, open, pushedAtMs]);
}
