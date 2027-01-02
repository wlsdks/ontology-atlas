import type { ReactNode, Ref } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs } from "@/shared/contract/git-history";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { AgentState } from "../../lib/agents-on-branches";
import type { BranchesPast } from "../../lib/branches-by-need";
import { useCommitAge } from "../../model/use-commit-age";
import { INK } from "./side-class";
import { SideBand, type BranchPicker } from "./SideBand";
import { BranchFacts } from "./SideLine";
import type { SideFold } from "./use-side-fold";

export interface Here {
  status: Pick<GitStatusResult, "branch" | "detached" | "headShortHash" | "upstream">;
  /** `null` until they are read. */
  refs: ListedRefs | null;
  past: BranchesPast | null | undefined;
  agents: ReadonlyMap<string, AgentState>;
  /** What the bar's presses say of the branch, before what the default branch lacks of it. */
  said: ReactNode;
  /** `null` while another place opens the list of branches. */
  picker: BranchPicker | null;
}

/** The checked-out branch and the one thing to know of it: at the top of the sidebar, or first in the bar while that is folded. */
export function HereBand({ status, refs, past, agents, said, picker, isOpen, isInBar = false, fold, foldRef }: Here & { isOpen: boolean; isInBar?: boolean; fold: SideFold | null; foldRef?: Ref<HTMLButtonElement> }) {
  const t = useTranslations("atlasGit");
  const ageOf = useCommitAge();
  const here = refs?.branches.find((branch) => branch.isCurrent) ?? null;
  const upstream = here?.upstream?.kind === "held" ? here.upstream : null;
  // The default branch has no count of its own: what it holds over the one all are measured against is its distance from it.
  const commits = here === null ? null : (past?.commits?.[here.name] ?? (upstream !== null && upstream.name === past?.against ? (upstream.apart?.ahead ?? null) : null));
  const hasLanded = here !== null && past?.landedAs?.[here.name] !== undefined;
  const seen = here === null ? null : (agents.get(here.name) ?? null);
  const agent = seen === "open" ? null : seen;
  const lastCommitAt = commits === null && past !== undefined ? (here?.committedAt ?? null) : null;
  // With nothing else to say it names the branch it follows, so that the line under the name is not left empty.
  const isSilent = !said && status.detached !== true && agent === null && commits === null && lastCommitAt === null;
  const facts = () => {
    if (said)
      return (
        <>
          {agent === "changing" ? null : <BranchFacts agent={agent} commits={null} against="" />}
          {said}
        </>
      );
    if (isSilent) return <span className="truncate">{status.upstream}</span>;
    if (status.detached) return <span className="truncate">{t("place.alone")}</span>;
    return (
      <>
        <BranchFacts agent={agent} commits={hasLanded ? null : commits} against={past?.against ?? ""} quiet={INK.plain} />
        {hasLanded ? <span data-side-landed="" className="truncate">{t("place.landed", { branch: past?.against ?? "" })}</span> : null}
        {lastCommitAt === null ? null : <span className="truncate">{t("side.lastCommitAt", { when: ageOf(lastCommitAt) })}</span>}
      </>
    );
  };
  return (
    <SideBand
      // Git's status names no branch before its first commit.
      name={status.detached ? (status.headShortHash ?? "") : (status.branch ?? (refs?.head.kind === "branch" ? refs.head.name : ""))}
      isCommit={status.detached === true}
      upstream={status.detached ? null : (status.upstream ?? null)}
      facts={isSilent && !status.upstream ? null : facts()}
      picker={picker}
      isReady={refs !== null}
      isOpen={isOpen}
      isInBar={isInBar}
      fold={fold}
      foldRef={foldRef}
    />
  );
}
