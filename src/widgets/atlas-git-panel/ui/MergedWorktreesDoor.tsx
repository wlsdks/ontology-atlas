import { useEffect, useState } from "react";
import { controlClass } from "@/shared/ui";
import { Link } from "@/shared/ui/routing/link";
import { readUntilInTime } from "@/shared/lib/work-status/late-read";
import { readWorkStatus } from "@/shared/lib/work-status/tauri-work-status";
import type { Translator } from "../lib/translator";

/**
 * The way from Git to Monitor's Worktrees, drawn only while worktrees whose work is already in the
 * base branch are left. Read once per folder, and again in a minute while Git was late for all or part
 * of it; a read that fails or finds none draws nothing.
 */
export function MergedWorktreesDoor({ t, vaultPath }: { t: Translator; vaultPath: string | null }) {
  const [read, setRead] = useState<{ path: string; merged: number } | null>(null);
  useEffect(() => {
    if (!vaultPath) return undefined;
    const settle = (merged: number) => setRead({ path: vaultPath, merged });
    return readUntilInTime({
      read: () => readWorkStatus(vaultPath),
      answered: (snapshot) => settle(snapshot?.worktrees.filter(({ standing, mainCheckout, missing }) => standing === "merged" && !mainCheckout && !missing).length ?? 0),
      failed: () => settle(0),
      isPartial: (snapshot) => snapshot?.whole === false,
    });
  }, [vaultPath]);
  if (read === null || read.path !== vaultPath || read.merged === 0) return null;
  return (
    <p className="git-fade-in mb-3 flex-none">
      <Link
        to="/$locale/work-status/"
        search={{ view: "worktrees" }}
        data-testid="atlas-git-merged-worktrees"
        className={controlClass({ shape: "link", className: "rounded-[var(--radius-chip)] underline-offset-2 hover:underline" })}
      >
        {t("monitorWorktrees", { count: read.merged })}
      </Link>
    </p>
  );
}
