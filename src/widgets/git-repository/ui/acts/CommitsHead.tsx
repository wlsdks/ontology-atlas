import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs, RefFork } from "@/shared/contract/git-history";
import { Button, controlClass } from "@/shared/ui";

import type { AgentState } from "../../lib/agents-on-branches";
import type { GitPlace } from "../../lib/git-place";
import type { LookedAt } from "../../lib/looked-at";
import { mergeSourceOf, switchToOf } from "../../lib/named-branch";
import type { LaneInk } from "../../lib/tree/inks";
import type { BranchActs } from "../../model/use-branch-acts";
import type { MergeSource } from "../../model/use-merge";
import { BRANCH_INK } from "../branch-ink";
import { PlaceHead } from "../PlaceHead";
import { heldIn, useCommitsFacts } from "../use-place-facts";
import { AnswerPress } from "./AnswerPress";
import type { useMergeSaid } from "./merge/use-merge-said";
import { useReturnedWords } from "./returned-words";

const LANDED_COMMIT = controlClass({ shape: "link", size: "lg", tone: "strong", className: "font-mono text-label underline decoration-[color:var(--color-border-strong)] underline-offset-3" });

/** The head over the commits of a branch, a tag or a worktree: what it is, and Switch or what stands against it. */
export function CommitsHead({ place, looked, refs, fork, ink, agent, files, acts, merged, landedAs, onOpenCommit, onMerge, onNewBranch, onOpenWork }: {
  place: Extract<GitPlace, { kind: "branch" | "remote" | "tag" | "worktree" }>;
  looked: Extract<LookedAt, { kind: "commits" }> | null;
  refs: ListedRefs | null;
  /** `undefined` while it is read. */
  fork: RefFork | null | undefined;
  /** Of the branch's line in History. */
  ink: LaneInk | undefined;
  /** The agent seen in the worktree that has the branch open. */
  agent: AgentState | undefined;
  /** Uncommitted files here. */
  files: number;
  acts: BranchActs;
  /** What a merge into this branch came to. */
  merged: ReturnType<typeof useMergeSaid>;
  /** Asks before anything is merged. */
  onMerge: (source: MergeSource) => void;
  /** Asks for the name of a branch from this commit. */
  onNewBranch: (start: { name: string; commit: string }) => void;
  /** The commit of the default branch that has its changes; `null` where none is known. */
  landedAs: string | null;
  onOpenCommit: (hash: string) => void;
  onOpenWork: (worktreeId: string) => void;
}) {
  const t = useTranslations("atlasGit.act");
  const says = useTranslations("atlasGit.place");
  const { factsOf, agentOf } = useCommitsFacts();
  const returnedWords = useReturnedWords();
  const name = looked?.worktree?.folderName ?? looked?.name ?? ("name" in place ? place.name : "");
  /** In place of how many commits the default branch lacks, which reads as work still to merge. */
  const landedFacts = () =>
    landedAs === null || !fork ? null : says.rich("landedAs", {
      branch: fork.against,
      commit: () => <button type="button" data-testid="git-landed-commit" onClick={() => onOpenCommit(landedAs)} className={LANDED_COMMIT}>{landedAs.slice(0, 7)}</button>,
    });
  const head = (more: { kept?: 1 | 2; facts?: ReactNode; answer?: object; agent?: ReturnType<typeof agentOf>; note?: ReactNode; press?: ReactNode }) => (
    <PlaceHead kind={place.kind} name={name} ink={ink && BRANCH_INK[ink]} facts={landedFacts() ?? factsOf(looked, fork) ?? (fork === undefined ? "" : null)} {...more} />
  );
  if (looked === null || refs === null) return head({});

  const isCurrent = looked.branch?.isCurrent === true;
  const { said } = acts;
  if (isCurrent && place.kind === "branch" && merged !== null) return head({ answer: merged.answer, facts: merged.whole, press: merged.press ?? undefined });
  if (isCurrent && place.kind === "branch" && (said?.kind === "switched" || said?.kind === "back") && said.branch === place.name) {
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
      facts: t(said.stash !== null ? (said.isNew ? "madeStashed" : "switchedStashed") : said.isNew ? "made" : "switched", { count: said.files }),
      note: lines.length === 0 ? null : lines.map((words, at) => <p key={at}>{words}</p>),
      press: leftCommit !== null ? (
        <AnswerPress onClick={() => onNewBranch({ name: leftCommit.hash.slice(0, 7), commit: leftCommit.hash })}>{t("newBranchAsks")}</AnswerPress>
      ) : from === null ? undefined : <AnswerPress busy={acts.running === "switch"} onClick={() => void acts.back()}>{t("goBack")}</AnswerPress>,
    });
  }

  const source = place.kind === "tag" ? null : mergeSourceOf(refs, place.kind === "remote" ? place.name : (looked.branch?.name ?? ""));
  // To merge what has landed would bring the same changes again.
  const mergePress = source === null || landedAs !== null ? null : (
    <Button size="sm" variant="outline" data-testid="git-merge" aria-label={t("merged.pressName", { branch: source.name })} busy={acts.running === "merge"} onClick={() => onMerge(source)}>{t("mergeAsk.go")}</Button>
  );
  const pressesWith = (press: ReactNode) => (mergePress === null ? press : <span className="flex gap-2">{press}{mergePress}</span>);
  const folder = heldIn(refs, looked);
  if (folder !== null) {
    const worktreeId = looked.worktree?.id ?? looked.branch?.openInWorktreeId ?? null;
    return head({
      agent: agentOf(agent),
      note: says("heldElsewhere", { folder }),
      kept: 2,
      press: pressesWith(
        agent === undefined || agent === "changing" || worktreeId === null ? null : (
          <Button size="sm" variant={agent === "waiting" ? "primary" : "outline"} data-testid="git-open-work" onClick={() => onOpenWork(worktreeId)}>{t(agent === "waiting" ? "answerAgent" : "seeWork")}</Button>
        ),
      ),
    });
  }
  const { start } = looked;
  if (place.kind === "tag" && start !== null) {
    return head({ note: t("tagNote"), press: <Button size="sm" data-testid="git-branch-from" onClick={() => onNewBranch({ name: looked.name, commit: start })}>{t("newBranchAsks")}</Button> });
  }
  const goal = isCurrent || source === null ? null : switchToOf(refs, source);
  if (goal === null) return head({ press: mergePress ?? undefined });
  return head({
    kept: 1,
    note: acts.waits ? t(`waits.${acts.waits}`) : files > 0 ? t("willAsk", { count: files }) : goal.kind === "remote" ? t("remoteNote") : null,
    press: pressesWith(
      <Button size="sm" data-testid="git-switch" waiting={acts.waits !== null} busy={acts.running === "switch"} onClick={() => void acts.want({ kind: "switch", to: goal })}>
        {t("switch")}
      </Button>,
    ),
  });
}
