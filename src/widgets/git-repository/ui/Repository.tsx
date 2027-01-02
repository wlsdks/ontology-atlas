import { useCallback, useImperativeHandle, useMemo, useState, type Ref } from "react";
import { useTranslations } from "use-intl";

import { useCommitName } from "@/features/commit-author";
import type { ListedRefs } from "@/shared/contract/git-history";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";
import { useDelayedVisible } from "@/shared/lib/render-timing/use-presence";
import { Button } from "@/shared/ui";

import type { AgentState } from "../lib/agents-on-branches";
import type { BranchesPast } from "../lib/branches-by-need";
import { placeId, type GitPlace } from "../lib/git-place";
import { commitAlone, lookedAt } from "../lib/looked-at";
import { holderOf } from "../lib/tree/checked-out";
import { withoutLanded } from "../lib/tree/open-branches";
import { useGithubAnswer } from "../model/github/use-github";
import { useFork } from "../model/use-fork";
import { useBranchInks } from "../model/tree/use-branch-inks";
import { useBranchTree } from "../model/tree/use-branch-tree";
import type { NameCommit, OpenedCommit } from "../model/use-opened-commit";
import { useRepositoryChanges, type ReadBeside } from "../model/use-repository-changes";
import { AgentsView } from "./agents/AgentsView";
import { ChangesView } from "./ChangesView";
import { CommitsView } from "./CommitsView";
import { placeOfSaid } from "../model/branch-acts";
import type { BranchActs } from "../model/use-branch-acts";
import type { MergeSource } from "../model/use-merge";
import { useMergeSaid } from "./acts/merge/use-merge-said";
import { CommitsHead } from "./acts/CommitsHead";
import { PoppedNotes, PoppedWords } from "./acts/PoppedWords";
import { StashHead } from "./acts/StashHead";
import { GithubView } from "./github/GithubView";
import { PlaceHead } from "./PlaceHead";
import { StashView } from "./StashView";

export interface RepositoryHandle {
  /** Reads the files and the bar and shows both at once. `isAfterAct`: the bar did an act. */
  readAll: (isAfterAct: boolean) => Promise<void>;
}

/** Which branch holds this one is read in some milliseconds; a slow answer keeps no other fact back. */
const TREE_WAITED_FOR_MS = 300;

const NO_NAMES: ReadonlyMap<string, string> = new Map();

/**
 * The list and the page of what the sidebar has open: the uncommitted files, the commits of a branch, tag
 * or worktree, or a stash. The files are read whichever stands, for the bar tells of no other commit than they do.
 */
export function Repository({ ref, vaultPath, place, refs, past, agents, documentNames = NO_NAMES, status, document, onDocumentRead, commit, nameCommit, onCommitGone, onOpenInHistory, readBar, onActed, onPull, branchActs, onMerge, onNewBranch, onOpenWork, onSeeChanges, listSeat }: {
  ref?: Ref<RepositoryHandle>;
  vaultPath: string;
  place: Exclude<GitPlace, { kind: "ontology" }>;
  /** What the repository names; `null` until it is read. */
  refs: ListedRefs | null;
  past: BranchesPast | null | undefined;
  /** The agents seen on each branch, by its name. */
  agents: ReadonlyMap<string, AgentState>;
  documentNames?: ReadonlyMap<string, string>;
  status: GitStatusResult;
  document?: string;
  onDocumentRead: () => void;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  onCommitGone: (hash: string) => void;
  /** A commit made here, opened among the past ones. */
  onOpenInHistory: (opened: OpenedCommit) => void;
  /** Reads the repository for the bar, which shows it when the files are shown. */
  readBar: () => Promise<ReadBeside>;
  /** An act of this page was done. */
  onActed: () => void;
  onPull: () => void;
  branchActs: BranchActs;
  /** Asks before a branch is merged into the checked-out one. */
  onMerge: (source: MergeSource) => void;
  /** Asks for the name of a new branch, from the checked-out commit at `null`. */
  onNewBranch: (start: { name: string; commit: string } | null) => void;
  /** Leads to the agents of a worktree on the Work screen. */
  onOpenWork: (worktreeId: string) => void;
  onSeeChanges: () => void;
  /** In the title bar: where the press that brings the list stands on a narrow page. */
  listSeat: HTMLElement | null;
}) {
  const t = useTranslations("atlasGit");
  const changes = useRepositoryChanges(vaultPath, readBar);
  const { refresh, read } = changes;
  const { shown } = read;
  const name = useCommitName(vaultPath, shown?.head);
  const { read: readName } = name;
  const [acts, setActs] = useState(0);
  /** After an act, wherever it was pressed, the name and the commits are read too. */
  const readAll = useCallback(
    async (isAfterAct: boolean, notBefore?: Promise<void>) => {
      await Promise.all([refresh(isAfterAct, notBefore), isAfterAct ? readName() : null]);
      if (isAfterAct) setActs((before) => before + 1);
    },
    [refresh, readName],
  );
  useImperativeHandle(ref, () => ({ readAll }), [readAll]);
  const readAgain = (notBefore?: Promise<void>) => {
    onActed();
    return readAll(true, notBefore);
  };

  const left = place.kind === "left" ? (branchActs.left.find(({ hash }) => hash === place.hash) ?? { hash: place.hash, title: "" }) : null;
  const looked = left !== null ? commitAlone(left.title, left.hash) : refs === null ? null : lookedAt(refs, place);
  const id = placeId(place);
  const isHere = place.kind === "history";
  /** The checked-out commit: until the files are read, as the repository names it. */
  const headNow = shown === null ? refs?.head.hash : shown.head;
  const tree = useBranchTree(vaultPath, { refs, acts });
  const { read: treeRead } = tree;
  const landedAs = past?.landedAs;
  const openTree = useMemo(() => (treeRead === null || landedAs === undefined ? treeRead : withoutLanded(treeRead, landedAs)), [treeRead, landedAs]);
  const isTreeSettled = tree.read !== null || tree.isRefused;
  const isTreeLate = useDelayedVisible(place.kind === "branch" && !isTreeSettled, TREE_WAITED_FOR_MS);
  const commits = looked?.kind !== "commits" ? null : place.kind === "branch" ? { ...looked, heldBy: holderOf(tree.read?.tree ?? null, place.name) } : looked;
  const inks = useBranchInks(vaultPath, agents);
  const isPlain = tree.isRefused && tree.read === null;
  const fork = useFork(vaultPath, isHere ? (isPlain ? (headNow ?? null) : null) : (commits?.start ?? null), refs);
  const github = useGithubAnswer();
  const merged = useMergeSaid(vaultPath, branchActs, status);
  const { said } = branchActs;
  const result = said !== null && placeId(placeOfSaid(said)) === id ? said : null;
  if (place.kind === "changes") {
    return (
      <ChangesView
        vaultPath={vaultPath}
        documentNames={documentNames}
        status={status}
        changes={changes}
        name={name}
        acts={acts}
        readAgain={readAgain}
        document={document}
        onDocumentRead={onDocumentRead}
        onOpenCommit={onOpenInHistory}
        onPull={onPull}
        said={branchActs.said?.kind === "popped" ? <PoppedWords said={branchActs.said} acts={branchActs} /> : null}
        saidUnder={branchActs.said?.kind === "popped" ? <PoppedNotes said={branchActs.said} /> : null}
        result={result}
        mergeCame={branchActs.said?.kind === "merge-stopped" ? branchActs.said : null}
        toSee={branchActs.toSee}
        onSeen={() => branchActs.see(null)}
        listSeat={listSeat}
      />
    );
  }
  if (place.kind === "agents") return <AgentsView key={vaultPath} vaultPath={vaultPath} top={status.repoRoot ?? null} onActed={() => void readAgain()} listSeat={listSeat} />;
  if (place.kind === "github") return github === null ? null : <GithubView key={vaultPath} vaultPath={vaultPath} ownName={name.identity?.name ?? null} github={github} inks={inks} commit={commit} nameCommit={nameCommit} listSeat={listSeat} />;
  if (place.kind === "stash") {
    const stash = looked?.kind === "stash" ? looked.stash : (branchActs.dropped.find((each) => each.stash.hash === place.hash)?.stash ?? null);
    return (
      <StashView
        key={id}
        vaultPath={vaultPath}
        hash={place.hash}
        head={(files) => <StashHead key={id} stash={stash} files={files?.length ?? null} onBranch={refs?.head.kind === "branch" ? refs.head.name : null} acts={branchActs} onSeeChanges={onSeeChanges} />}
        result={result}
        listSeat={listSeat}
      />
    );
  }
  const landing = branchActs.landing && { before: branchActs.landing.before, commit: branchActs.landing.commit, isMerge: branchActs.landing.how === "merge", theirs: branchActs.landing.theirs };
  const alone = isHere && refs?.head.kind === "detached" ? refs.head.hash.slice(0, 7) : null;
  const named = "name" in place || "path" in place ? place : null;
  const headOf = () => {
    if (alone !== null) {
      return <PlaceHead kind="history" name={alone} facts={t("place.alone")} note={t("place.aloneNote")} press={<Button size="sm" data-testid="git-branch-from" onClick={() => onNewBranch(null)}>{t("act.newBranchAsks")}</Button>} />;
    }
    if (left !== null) {
      return (
        <PlaceHead
          kind="left"
          name={left.title || left.hash.slice(0, 7)}
          facts={t.rich("act.leftFacts", { commit: left.hash.slice(0, 10), b: (words) => <span className="font-mono text-label">{words}</span> })}
          note={t("act.leftKeep")}
          press={<Button size="sm" data-testid="git-branch-from" onClick={() => onNewBranch({ name: left.hash.slice(0, 7), commit: left.hash })}>{t("act.newBranchAsks")}</Button>}
        />
      );
    }
    if (named === null) return isHere && isPlain && merged !== null ? <PlaceHead kind="history" name={shown?.branch ?? ""} facts={merged.whole} answer={merged.answer} press={merged.press ?? undefined} /> : null;
    return (
      <CommitsHead
        place={named}
        looked={commits}
        refs={refs}
        fork={fork.isAnswered && (place.kind !== "branch" || isTreeSettled || isTreeLate) ? (fork.read?.fork ?? null) : undefined}
        ink={commits?.branch ? inks.get(commits.branch.name) : undefined}
        agent={commits?.branch ? agents.get(commits.branch.name) : undefined}
        files={shown?.total ?? 0}
        acts={branchActs}
        merged={merged}
        landedAs={(place.kind === "branch" && past?.landedAs?.[place.name]) || null}
        onOpenCommit={(hash) => onOpenInHistory({ hash, changedMeanwhile: [] })}
        onMerge={onMerge}
        onNewBranch={onNewBranch}
        onOpenWork={onOpenWork}
      />
    );
  };
  return (
    <CommitsView
      key={id}
      vaultPath={vaultPath}
      of={isHere ? { id: null, head: headNow } : { id, head: commits === null ? undefined : commits.start }}
      tree={isHere ? { ...tree, read: openTree } : null}
      agents={agents}
      fork={fork}
      isBranch={isHere ? shown?.branch != null : place.kind !== "worktree" || commits?.branch != null}
      status={status}
      upstream={isHere ? (status.upstream !== null && status.upstreamHash ? { name: status.upstream, hash: status.upstreamHash } : null) : (commits?.upstream ?? null)}
      ownName={name.identity?.name ?? null}
      uncommitted={shown?.total ?? 0}
      acts={acts}
      landing={landing}
      said={merged}
      head={headOf()}
      result={result}
      commit={commit}
      nameCommit={nameCommit}
      onCommitGone={onCommitGone}
      listSeat={listSeat}
    />
  );
}
