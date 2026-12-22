import { useState } from "react";
import { useTranslations } from "use-intl";

import { useVisibleClock } from "@/shared/lib/render-timing/use-visible-clock";

import type { CommitRun } from "../../model/next-commit";

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1_000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** What runs and for how long. The seconds change for the eye alone: a listener hears it once. */
export function CommitRunning({ run }: { run: CommitRun }) {
  const t = useTranslations("atlasGit");
  const nowMs = useVisibleClock(1_000);
  const wordsAt = (atMs: number) => {
    if (run.step === "push") return t("track.pushing");
    return t(run.runsHooks ? "commit.hooks" : "commit.running", { time: clock(atMs - run.sinceMs) });
  };
  const [startedAtMs] = useState(nowMs);
  return (
    <span data-testid="git-commit-running" className="min-w-0 flex-1 truncate text-body text-[color:var(--color-text-secondary)] tabular-nums">
      <span role="status" className="sr-only">{wordsAt(startedAtMs)}</span>
      <span aria-hidden>{wordsAt(nowMs)}</span>
    </span>
  );
}
