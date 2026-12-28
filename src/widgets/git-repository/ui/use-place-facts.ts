import { useFormatter, useTranslations } from "use-intl";

import type { ListedRefs, RefFork, Stash } from "@/shared/contract/git-history";

import type { AgentState } from "../lib/agents-on-branches";
import { dayApart } from "../lib/day-apart";
import { folderNameOf, type LookedAt } from "../lib/looked-at";

/** Another worktree's folder that has the branch checked out, by its own name. */
export function heldIn(refs: ListedRefs, looked: LookedAt | null): string | null {
  if (looked?.kind !== "commits") return null;
  const path = looked.branch?.openIn ?? (looked.worktree?.isThis === false ? looked.worktree.path : null);
  if (path === null) return null;
  return refs.worktrees.find((worktree) => worktree.path === path)?.folderName ?? folderNameOf(path);
}

/** What the head over the list says of a branch, a tag or a worktree under its name: how far it is from the default branch, and where it is open. `undefined` while it is read. */
export function useCommitsFacts() {
  const t = useTranslations("atlasGit.place");
  const factsOf = (looked: LookedAt | null, fork: RefFork | null | undefined): string | null | undefined => {
    if (looked === null || fork === undefined) return undefined;
    if (looked.kind !== "commits") return null;
    // Of a worktree its folder is the name, and the branch in it the first thing to say.
    if (looked.worktree !== null) return looked.name;
    if (fork === null || fork.commits === null || looked.branch?.name === fork.defaultBranch) return null;
    const { commits: count, changedFiles: files, defaultBranch: branch } = fork;
    if (count > 0 && fork.hash === null) return t("apart", { count, branch });
    return count > 0 && files !== null ? t("notHeldFiles", { count, files, branch }) : t("notHeld", { count, branch });
  };
  const noteOf = (refs: ListedRefs | null, looked: LookedAt | null): string | null => {
    const folder = refs === null ? null : heldIn(refs, looked);
    return folder === null ? null : t("openIn", { folder });
  };
  const agentOf = (state: AgentState | undefined) => (state === undefined || state === "open" ? null : { state, words: t(state === "working" ? "agentWorks" : "agentWaits") });
  return { factsOf, noteOf, agentOf };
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
