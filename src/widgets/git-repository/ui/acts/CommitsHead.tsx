import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs, RefFork } from "@/shared/contract/git-history";
import type { SwitchTo } from "@/shared/lib/git/repository/branch-acts";
import { Button } from "@/shared/ui";

import type { AgentState } from "../../lib/agents-on-branches";
import type { GitPlace } from "../../lib/git-place";
import type { LookedAt } from "../../lib/looked-at";
import type { BranchActs } from "../../model/use-branch-acts";
import { PlaceHead } from "../PlaceHead";
import { heldIn, useCommitsFacts } from "../use-place-facts";
import { AnswerPress } from "./AnswerPress";
import { useReturnedWords } from "./returned-words";

/** The local branch or the remote's that Switch goes to. A remote's branch that stands here at the same commit is that one. */
function goalOf(refs: ListedRefs, place: GitPlace): SwitchTo | null {
  if (place.kind === "branch") return { kind: "local", branch: place.name };
  if (place.kind !== "remote") return null;
  for (const remote of refs.remotes) {
    const found = remote.branches.find((branch) => `${remote.name}/${branch.name}` === place.name);
    if (!found) continue;
    const own = refs.branches.find((branch) => branch.name === found.name && branch.hash === found.hash);
    return own ? { kind: "local", branch: own.name } : { kind: "remote", remote: remote.name, branch: found.name };
  }
  return null;
}

/** The head over the commits of a branch, a tag or a worktree: what it is, and Switch or what stands against it. */
export function CommitsHead({ place, looked, refs, fork, agent, files, acts, onNewBranch, onOpenWork }: {
  place: Extract<GitPlace, { kind: "branch" | "remote" | "tag" | "worktree" }>;
  looked: Extract<LookedAt, { kind: "commits" }> | null;
  refs: ListedRefs | null;
  /** `undefined` while it is read. */
  fork: RefFork | null | undefined;
  /** The agent seen in the worktree that has the branch open. */
  agent: AgentState | undefined;
  /** Uncommitted files here. */
  files: number;
  acts: BranchActs;
  /** Asks for the name of a branch from this commit. */
  onNewBranch: (start: { name: string; commit: string }) => void;
  onOpenWork: (worktreeId: string) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const says = useTranslations("atlasGit.place");
  const { factsOf, agentOf } = useCommitsFacts();
  const returnedWords = useReturnedWords();
  const name = looked?.worktree?.folderName ?? looked?.name ?? ("name" in place ? place.name : "");
  const head = (more: { kept?: 1 | 3; facts?: ReactNode; answer?: object; agent?: ReturnType<typeof agentOf>; note?: ReactNode; press?: ReactNode }) => (
    <PlaceHead kind={place.kind} name={name} facts={factsOf(looked, fork)} {...more} />
  );
  if (looked === null || refs === null) return head({});

  const isCurrent = looked.branch?.isCurrent === true;
  const { said } = acts;
  if (isCurrent && place.kind === "branch" && said !== null && "branch" in said && said.branch === place.name) {
    if (said.kind === "back") {
      const lines = said.returned === null ? [] : returnedWords(said.returned);
      return head({
        answer: said,
        facts: t(said.returned === null ? "back" : "backPopped", { count: said.files }),
        note: lines.length === 0 ? null : lines.map((words) => <p key={words}>{words}</p>),
      });
    }
    const { leftCommit, from } = said;
    const lines: ReactNode[] = [
      ...(from === null ? [] : [t.rich("from", { branch: from, b: (words) => <span className="font-mono text-label">{words}</span> })]),
      ...(said.stash !== null && from !== null ? [t("backBrings")] : []),
      ...(leftCommit === null ? [] : [t("leftKept"), t("leftKeep")]),
      ...(said.isUnseen ? [t("unseen")] : []),
      ...(said.isHookLeftOut ? [t("hookLeftOut")] : []),
    ];
    return head({
      answer: said,
      facts: said.stash !== null ? t("switchedStashed", { count: said.files }) : t("switched", { count: said.files }),
      note: lines.length === 0 ? null : lines.map((words, at) => <p key={at}>{words}</p>),
      press: leftCommit !== null ? (
        <AnswerPress onClick={() => onNewBranch({ name: leftCommit.hash.slice(0, 7), commit: leftCommit.hash })}>{t("newBranchAsks")}</AnswerPress>
      ) : from === null ? undefined : <AnswerPress busy={acts.running === "switch"} onClick={() => void acts.back()}>{t("goBack")}</AnswerPress>,
    });
  }

  const folder = heldIn(refs, looked);
  if (folder !== null) {
    const worktreeId = looked.worktree?.id ?? looked.branch?.openInWorktreeId ?? null;
    return head({
      agent: agentOf(agent),
      note: <>{says("heldElsewhere")}<span className="block truncate font-mono text-label" title={folder}>{folder}</span></>,
      kept: 3,
      press:
        agent === undefined || worktreeId === null ? undefined : (
          <Button size="sm" variant={agent === "waiting" ? "primary" : "outline"} data-testid="git-open-work" onClick={() => onOpenWork(worktreeId)}>{t(agent === "waiting" ? "answerAgent" : "seeWork")}</Button>
        ),
    });
  }
  const { start } = looked;
  if (place.kind === "tag" && start !== null) {
    return head({ note: t("tagNote"), press: <Button size="sm" data-testid="git-branch-from" onClick={() => onNewBranch({ name: looked.name, commit: start })}>{t("newBranchAsks")}</Button> });
  }
  const goal = isCurrent ? null : goalOf(refs, place);
  if (goal === null) return head({});
  return head({
    kept: 1,
    note: acts.waits ? t(`waits.${acts.waits}`) : files > 0 ? t("willAsk", { count: files }) : goal.kind === "remote" ? t("remoteNote") : null,
    press: (
      <Button size="sm" data-testid="git-switch" waiting={acts.waits !== null} busy={acts.running === "switch"} onClick={() => void acts.want({ kind: "switch", to: goal })}>
        {t("switch")}
      </Button>
    ),
  });
}
