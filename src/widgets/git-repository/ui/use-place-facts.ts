import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "use-intl";

import type { ListedRefs, Stash } from "@/shared/contract/git-history";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { commitsNotInHead } from "@/shared/lib/git/repository/refs";

import { dayApart } from "../lib/day-apart";
import type { LookedAt } from "../lib/looked-at";

/** Commits from `start` that what is checked out does not hold; `null` until Git has counted, or where it took too long. */
function useNotInHead(vaultPath: string, start: string | null, head: string | null): number | null {
  const asked = `${start} ${head}`;
  const [counted, setCounted] = useState<{ asked: string; count: number | null } | null>(null);
  useEffect(() => {
    if (start === null || head === null || start === head) return undefined;
    let isOver = false;
    commitsNotInHead(vaultPath, start).then(
      (count) => {
        if (!isOver) setCounted({ asked, count });
      },
      (error: unknown) => reportWebviewError("unhandledrejection", error),
    );
    return () => {
      isOver = true;
    };
  }, [vaultPath, start, head, asked]);
  if (start !== null && start === head) return 0;
  return counted?.asked === asked ? counted.count : null;
}

/** Another worktree's folder that has the branch checked out, by its own name. */
export function heldIn(refs: ListedRefs, looked: LookedAt | null): string | null {
  if (looked?.kind !== "commits") return null;
  const path = looked.branch?.openIn ?? (looked.worktree?.isThis === false ? looked.worktree.path : null);
  if (path === null) return null;
  return refs.worktrees.find((worktree) => worktree.path === path)?.folderName ?? path.split(/[\\/]/).pop() ?? path;
}

/** What the head over the list says of a branch, a tag or a worktree under its name. */
export function useCommitsFacts(vaultPath: string, refs: ListedRefs | null, looked: LookedAt | null): string | null {
  const t = useTranslations("atlasGit");
  const folder = refs === null ? null : heldIn(refs, looked);
  const isCurrent = looked?.kind === "commits" && looked.branch?.isCurrent === true;
  const start = looked?.kind === "commits" && folder === null && !isCurrent ? looked.start : null;
  const here = refs?.head ?? null;
  const count = useNotInHead(vaultPath, start, here?.hash ?? null);
  if (folder !== null) return t("place.openIn", { folder });
  if (start === null || count === null || here === null) return null;
  const branch = here.kind === "branch" ? here.name : here.hash.slice(0, 7);
  return count === 0 ? t("place.allHeld", { branch }) : t("place.notHeld", { count, branch });
}

/** When a stash was made, and on which branch. */
export function useStashFacts(): (stash: Stash) => string | null {
  const t = useTranslations("atlasGit");
  const format = useFormatter();
  return ({ madeAt, branch }) => {
    if (madeAt === null) return null;
    const at = new Date(madeAt);
    const now = new Date();
    const apart = dayApart(at, now);
    const time = format.dateTime(at, { hour: "numeric", minute: "2-digit" });
    const day =
      apart === 0 ? t("history.today") : apart === 1 ? t("history.yesterday") : format.dateTime(at, { month: "long", day: "numeric", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
    const when = `${day} ${time}`;
    return branch === null ? when : t("place.stashedAt", { when, branch });
  };
}
