import { useState } from "react";
import { useTranslations } from "use-intl";

import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

import type { CommitRun } from "../../model/next-commit";

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** What runs and for how long. The seconds change for the eye alone: a listener hears it once. */
export function CommitRunning({ run, isWaiting }: { run: CommitRun; /** Another change of the repository goes first. */ isWaiting: boolean }) {
  const t = useTranslations("atlasGit");
  const nowMs = useVisibleClock(1_000);
  const wordsAt = (atMs: number) => {
    if (run.step === "push") return t("track.pushing");
    return t(isWaiting ? "commit.waiting" : run.runsHooks ? "commit.hooks" : "commit.running", { time: clock(atMs - run.sinceMs) });
  };
  const [startedAtMs] = useState(nowMs);
  const whole = wordsAt(nowMs);
  const timeAt = run.step === "push" ? -1 : whole.lastIndexOf(" · ");
  return (
    <span data-testid="git-commit-running" title={whole} className="min-w-0 flex-1 text-body text-[color:var(--color-text-secondary)] tabular-nums">
      <span role="status" className="sr-only">{wordsAt(startedAtMs)}</span>
      {/* The words give way where there is little room, the time never. */}
      <span aria-hidden className="flex min-w-0">
        <span className="truncate">{timeAt === -1 ? whole : whole.slice(0, timeAt)}</span>
        {timeAt === -1 ? null : <span className="shrink-0 whitespace-pre">{whole.slice(timeAt)}</span>}
      </span>
    </span>
  );
}
