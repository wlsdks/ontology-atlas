import { useEffect, useState } from "react";
import { controlClass } from "@/shared/ui";
import { Link } from "@/shared/ui/routing/link";
import { readWorkStatus } from "@/shared/lib/work-status/tauri-work-status";
import type { Translator } from "../lib/translator";

/**
 * The way from Git to Monitor's Worktrees, drawn only while worktrees whose work is already in the
 * base branch are left. Read once per folder; a read that fails or finds none draws nothing.
 */
export function MergedWorktreesDoor({ t, vaultPath }: { t: Translator; vaultPath: string | null }) {
  const [read, setRead] = useState<{ path: string; merged: number } | null>(null);
  useEffect(() => {
    if (!vaultPath) return undefined;
    let isOver = false;
    const settle = (merged: number) => {
      if (!isOver) setRead({ path: vaultPath, merged });
    };
    readWorkStatus(vaultPath).then(
      (snapshot) => settle(snapshot?.worktrees.filter(({ standing, mainCheckout, missing }) => standing === "merged" && !mainCheckout && !missing).length ?? 0),
      () => settle(0),
    );
    return () => {
      isOver = true;
    };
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
