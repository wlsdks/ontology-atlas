import { useCallback, useImperativeHandle, useState, type Ref } from "react";
import { useTranslations } from "use-intl";

import type { ListedRefs } from "@/shared/contract/git-history";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { AgentState } from "../lib/agents-on-branches";
import { placeId, type GitPlace } from "../lib/git-place";
import { lookedAt } from "../lib/looked-at";
import { useFork } from "../model/use-fork";
import { useCommitName } from "../model/use-commit-name";
import type { NameCommit, OpenedCommit } from "../model/use-opened-commit";
import { useRepositoryChanges, type ReadBeside } from "../model/use-repository-changes";
import { ChangesView } from "./ChangesView";
import { CommitsView } from "./CommitsView";
import { PlaceHead } from "./PlaceHead";
import { StashView } from "./StashView";
import { heldIn, useCommitsFacts, useStashFacts } from "./use-place-facts";

export interface RepositoryHandle {
  /** Reads the files and the bar and shows both at once. `isAfterAct`: the bar did an act. */
  readAll: (isAfterAct: boolean) => Promise<void>;
}

const NO_NAMES: ReadonlyMap<string, string> = new Map();

/**
 * The list and the page of what the sidebar has open: the uncommitted files, the commits of a branch, tag
 * or worktree, or a stash. The files are read whichever stands, for the bar tells of no other commit than they do.
 */
export function Repository({ ref, vaultPath, place, refs, agents, documentNames = NO_NAMES, status, document, onDocumentRead, commit, nameCommit, onOpenInHistory, readBar, onActed, onPull, listSeat }: {
  ref?: Ref<RepositoryHandle>;
  vaultPath: string;
  place: Exclude<GitPlace, { kind: "ontology" }>;
  /** What the repository names; `null` until it is read. */
  refs: ListedRefs | null;
  /** The agents seen on each branch, by its name. */
  agents: ReadonlyMap<string, AgentState>;
  documentNames?: ReadonlyMap<string, string>;
  status: GitStatusResult;
  document?: string;
  onDocumentRead: () => void;
  /** The past commit the address names. */
  commit: string | null;
  nameCommit: NameCommit;
  /** A commit made here, opened among the past ones. */
  onOpenInHistory: (opened: OpenedCommit) => void;
  /** Reads the repository for the bar, which shows it when the files are shown. */
  readBar: () => Promise<ReadBeside>;
  /** An act of this page was done. */
  onActed: () => void;
  onPull: () => void;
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
    async (isAfterAct: boolean) => {
      await Promise.all([refresh(isAfterAct), isAfterAct ? readName() : null]);
      if (isAfterAct) setActs((before) => before + 1);
    },
    [refresh, readName],
  );
  useImperativeHandle(ref, () => ({ readAll }), [readAll]);
  const readAgain = () => {
    onActed();
    return readAll(true);
  };

  const looked = refs === null ? null : lookedAt(refs, place);
  const { factsOf, noteOf, agentOf } = useCommitsFacts();
  const stashFacts = useStashFacts();
  const id = placeId(place);
  const isHere = place.kind === "history";
  const commits = looked?.kind === "commits" ? looked : null;
  const fork = useFork(vaultPath, isHere ? (shown?.head ?? null) : (commits?.start ?? null), refs);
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
        listSeat={listSeat}
      />
    );
  }
  if (place.kind === "stash") {
    const stash = looked?.kind === "stash" ? looked.stash : null;
    return (
      <StashView
        key={id}
        vaultPath={vaultPath}
        hash={place.hash}
        head={() => <PlaceHead kind="stash" name={stash?.message ?? ""} facts={stash && stashFacts(stash)} />}
        listSeat={listSeat}
      />
    );
  }
  const alone = isHere && refs?.head.kind === "detached" ? refs.head.hash.slice(0, 7) : null;
  const headOf = () => {
    if (alone !== null) return <PlaceHead kind="history" name={alone} facts={t("place.alone")} note={t("place.aloneNote")} />;
    if (isHere) return null;
    const name = commits?.worktree?.folderName ?? commits?.name ?? ("name" in place ? place.name : "");
    const isElsewhere = commits !== null && refs !== null && heldIn(refs, commits) !== null;
    const state = (commits?.branch && agents.get(commits.branch.name)) ?? null;
    return <PlaceHead kind={place.kind} name={name} facts={factsOf(commits, fork.read?.fork ?? null)} agent={isElsewhere ? { state, words: agentOf(state) } : undefined} note={noteOf(refs, commits)} />;
  };
  return (
    <CommitsView
      key={id}
      vaultPath={vaultPath}
      of={isHere ? { id: null, head: shown === null ? undefined : shown.head } : { id, head: commits === null ? undefined : commits.start }}
      fork={fork}
      isBranch={isHere ? shown?.branch != null : place.kind !== "worktree" || commits?.branch != null}
      status={status}
      upstream={isHere ? (status.upstream !== null && status.upstreamHash ? { name: status.upstream, hash: status.upstreamHash } : null) : (commits?.upstream ?? null)}
      ownName={name.identity?.name ?? null}
      uncommitted={shown?.total ?? 0}
      acts={acts}
      head={headOf()}
      commit={commit}
      nameCommit={nameCommit}
      listSeat={listSeat}
    />
  );
}
