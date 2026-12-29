import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs, PastDefault } from "@/shared/contract/git-history";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { AgentState } from "../../lib/agents-on-branches";
import { useCommitAge } from "../../model/use-commit-age";
import { INK } from "./side-class";
import { SideBand, type BranchPicker } from "./SideBand";
import { BranchFacts } from "./SideLine";
import type { SideFold } from "./use-side-fold";

export interface Here {
  status: Pick<GitStatusResult, "branch" | "detached" | "headShortHash" | "upstream">;
  /** `null` until they are read. */
  refs: ListedRefs | null;
  past: PastDefault | null | undefined;
  agents: ReadonlyMap<string, AgentState>;
  /** What the bar's presses say of the branch, before what the default branch lacks of it. */
  said: ReactNode;
  /** `null` while another place opens the list of branches. */
  picker: BranchPicker | null;
}

/** The checked-out branch and the one thing to know of it: at the top of the sidebar, or first in the bar while that is folded. */
export function HereBand({ status, refs, past, agents, said, picker, isOpen, fold }: Here & { isOpen: boolean; /** `null` in the bar. */ fold: SideFold | null }) {
  const t = useTranslations("atlasGit");
  const ageOf = useCommitAge();
  const here = refs?.branches.find((branch) => branch.isCurrent) ?? null;
  const upstream = here?.upstream?.kind === "held" ? here.upstream : null;
  // The default branch has no count of its own: what it holds over the one all are measured against is its distance from it.
  const commits = here === null ? null : (past?.commits?.[here.name] ?? (upstream !== null && upstream.name === past?.against ? (upstream.apart?.ahead ?? null) : null));
  const agent = here === null ? null : (agents.get(here.name) ?? null);
  const facts = () => {
    if (said)
      return (
        <>
          <BranchFacts agent={agent} commits={null} against="" />
          {said}
        </>
      );
    if (status.detached) return <span className="truncate">{t("place.alone")}</span>;
    return (
      <>
        <BranchFacts agent={agent} commits={commits} against={past?.against ?? ""} quiet={INK.plain} />
        {commits === null && past !== undefined && here?.committedAt ? <span className="truncate">{t("side.lastCommitAt", { when: ageOf(here.committedAt) })}</span> : null}
      </>
    );
  };
  return (
    <SideBand
      name={status.detached ? (status.headShortHash ?? "") : (status.branch ?? "")}
      isCommit={status.detached === true}
      upstream={status.detached ? null : (status.upstream ?? null)}
      facts={facts()}
      picker={picker}
      isReady={refs !== null}
      isOpen={isOpen}
      fold={fold}
    />
  );
}
