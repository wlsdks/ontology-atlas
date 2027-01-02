import type { Stash } from "@/shared/contract/git-history";
import type { MergeWay, NotBack, NotSwitched, StashReturned, TextAside } from "@/shared/contract/branch-acts";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";
import type { BranchRefusal, BranchTip, ChangesGo, Here, LeftBranch, SwitchTo } from "@/shared/lib/git/repository/branch-acts";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import { CHANGES, HISTORY, type GitPlace } from "../lib/git-place";
import { folderMemory } from "./folder-memory";

/** Where a press wants to go: to a branch, or to a new one from another commit than the checked-out one. */
export type SwitchGoal = { kind: "switch"; to: SwitchTo } | { kind: "create"; name: string; commit: string };

export const branchOf = (goal: SwitchGoal): string => (goal.kind === "create" ? goal.name : goal.to.branch);

export interface AskedFile {
  path: string;
  added: number | null;
  removed: number | null;
}

/** What may become of the files, the first one chosen at first. */
export const WAYS: readonly ChangesGo[] = ["bring", "stash"];

/** Asked once before a switch: what becomes of the uncommitted files, or whether to go while an agent is open here. */
export interface SwitchQuestion {
  goal: SwitchGoal;
  /** What the page showed as the person pressed. */
  seen: Here;
  files: readonly AskedFile[];
  /** Of them all, `files` holds a part at most. */
  total: number;
  hasOpenAgent: boolean;
  /** What a look at the files left to choose from. */
  offers: SwitchOffer;
}

/** `both` ways until something stands against one; `files` are the ones it is about. */
export type SwitchOffer =
  | { kind: "both" }
  /** The other branch would write over them. */
  | { kind: "only-stash"; files: readonly string[] }
  /** A stash would not keep them as they are. */
  | { kind: "only-bring"; files: readonly string[] }
  /** In the way, and nothing takes them along: Git ignores them, or a stash would not keep them as they are. */
  | { kind: "nothing"; files: readonly string[]; because: "ignored" | "not-kept" }
  /** Nothing was switched: another program saved them during the press. */
  | { kind: "saved-meanwhile"; files: readonly string[] };

/** What the last act came to, said in the head of the place it opened. */
export type BranchSaid =
  /**
   * `leftCommit` is on no branch now. `from` is where *Go back* leads; `null` from no branch. `files` came along,
   * `stash` holds them otherwise. `isUnseen`: nobody could look whether the folder's files are the branch's.
   * `isNew`: the same press made the branch.
   */
  | { kind: "switched"; branch: string; isNew: boolean; from: string | null; files: number; stash: string | null; isHookLeftOut: boolean; isUnseen: boolean; leftCommit: LeftCommit | null }
  /** `returned` is what brought the files out of their stash; `null` where they came along. */
  | { kind: "back"; branch: string; files: number; returned: Returned | null }
  | { kind: "stashed"; stash: string; files: number; ended: StashEnd }
  | { kind: "popped"; files: number; message: string; returned: Returned }
  /** `before` and `commit`: where the merge found the branch and where it left it; `commits` came in. */
  | { kind: "merged"; branch: string; theirs: string; commits: number | null; before: string; commit: string }
  | { kind: "merge-undone"; branch: string; commit: string }
  /** All is merged and only the commit is missing; `said` are the last lines of Git. */
  | { kind: "merge-stopped"; because: "no-commit" | "by-person"; said: readonly string[] };

/** What a Pop has to say beside its files being back: why the stash is still listed, and which files may have other bytes. */
export type Returned = Omit<Extract<StashReturned, { kind: "returned" }>, "kind">;

/** The commit that was checked out alone and that no branch, remote or tag holds. */
export interface LeftCommit {
  hash: string;
  title: string;
}

/**
 * What the act around a stash came to: the stash was all of it, or a switch that did not follow or may not have.
 * `left` are uncommitted in the folder all the same: another program saved them meanwhile, or nobody could prove
 * them back.
 */
export type StashEnd =
  | { kind: "made"; left: readonly string[] }
  | { kind: "put-back" }
  | { kind: "not-switched"; because: NotSwitched; left: readonly string[] }
  /** `asked` is the branch of the switch, `null` where only a stash was made; `here` is what is checked out, where it could be read. */
  | { kind: "unclear"; asked: string | null; here: Here | null }
  | { kind: "not-returned" }
  /** Git gave a merge up, and the edits it could not leave in the folder are here. `kept` no stash holds. */
  | { kind: "not-merged"; left: readonly string[]; kept: readonly TextAside[]; said: readonly string[] };

/** What a merge left to be read beside the place it opened. It stands until the person closes it. */
export interface MergeNotice {
  id: number;
  ended: "merged" | "stopped" | "given-up" | "undone" | "only-files";
  /** Another program had gone to this branch since the press, and the merge landed there; its `branch` is `null` on a commit alone. */
  elsewhere: Here | null;
  /** Files of the merge that Git could not write, or put back by the undoing; `null` where nobody could look. */
  notWritten: readonly string[] | null;
  /** Git left them behind: nobody's work. */
  left: readonly string[];
  /** They may be somebody's work, so nothing here speaks of deleting them. */
  changed: readonly string[];
  kept: readonly TextAside[];
  said: readonly string[];
}

/** The merged branches a person may delete, as the page showed them. */
export interface DeleteAsked {
  branches: readonly (BranchTip & { committedAt: string | null })[];
  /** The names of those a person most likely keeps. */
  unticked: readonly string[];
  /** What has all their commits. */
  against: string;
  /** Whose branches stay: `GitHub`, or the remote by its name. `null` without one. */
  remote: string | null;
}

/** What deleting branches, or the undoing of it, came to. It stands until the person closes it. */
export type BranchesNotice = { id: number } & (
  | { kind: "deleted"; left: readonly LeftBranch[]; against: string }
  | { kind: "restored"; restored: readonly string[]; left: readonly NotBack[] }
);

/** A branch that got another name. It is told until the person closes it, or the next act of Git. */
export interface RenamedNotice {
  id: number;
  from: string;
  to: string;
  /** The remote whose branch of the old name it let go of. */
  unfollowed: string | null;
  /** The press took an earlier one back. */
  isBack: boolean;
}

export const placeOfSaid = (said: BranchSaid): GitPlace =>
  said.kind === "stashed" ? { kind: "stash", hash: said.stash }
  : said.kind === "popped" || said.kind === "merge-stopped" ? CHANGES
  : said.kind === "merged" || said.kind === "merge-undone" ? HISTORY
  : { kind: "branch", name: said.branch };

/** One deleted from the list, whose commit Git still has. */
export interface DroppedStash {
  stash: Stash;
  files: number;
}

export type BranchAct = "switch" | "create" | "stash" | "pop" | "drop" | "putBack" | "merge" | "undoMerge" | "deleteBranches" | "restoreBranches" | "rename";

interface BranchActsState {
  /** It ends in Rust whatever screen the person is on by then. */
  running: BranchAct | null;
  asked: SwitchQuestion | null;
  /** Stands until the next act of Git, however often the person goes elsewhere and comes back. */
  said: BranchSaid | null;
  dropped: readonly DroppedStash[];
  /** Left behind by a switch, until a branch is made at them. */
  left: readonly LeftCommit[];
  /** A changed file to open in Changes, once. */
  toSee: string | null;
  /** The commit a merge just made or moved to, from before it is read, the one it stood on and the branch that came in. */
  landing: { before: string; commit: string; how: MergeWay; theirs: string } | null;
  mergeNotice: MergeNotice | null;
  toDelete: DeleteAsked | null;
  branchesNotice: BranchesNotice | null;
  /** Every deleted branch that Undo can still bring back, the last deleted first, until the notice is closed. */
  deletedBranches: readonly BranchTip[];
  renamed: RenamedNotice | null;
}

/** For as long as the app runs, so a deleted stash can be put back until Atlas closes. */
export const branchActs = folderMemory<BranchActsState>("git-branch-acts", { running: null, asked: null, said: null, dropped: [], left: [], toSee: null, landing: null, mergeNotice: null, toDelete: null, branchesNotice: null, deletedBranches: [], renamed: null });

/** Why Switch, Stash and Pop change nothing now. */
export type ActWait = "agentWorks" | "agentWaits" | "stopped" | "busy";

/**
 * `here` are the sessions in the open folder's own worktree: one in another worktree holds nothing back. An agent's
 * next write after a switch would land on another branch than its first.
 */
export function actWaitOf(here: readonly AgentHere[], status: GitStatusResult | null, isBusy: boolean): ActWait | null {
  if (status?.operation) return "stopped";
  if (here.some((session) => session.state === "working")) return "agentWorks";
  if (here.some((session) => session.state === "waiting")) return "agentWaits";
  return isBusy ? "busy" : null;
}

/** What is left to offer when files are in the way; of files that Git ignores a stash holds none. */
export function offerOver({ changed, new: added, ignored }: Extract<BranchRefusal, { kind: "in-way" }>, before: SwitchOffer): SwitchOffer {
  if (ignored.length > 0) return { kind: "nothing", files: ignored, because: "ignored" };
  const files = [...changed, ...added];
  return before.kind === "only-bring" ? { kind: "nothing", files, because: "not-kept" } : { kind: "only-stash", files };
}

/** What is left once a stash would not keep `files` as they are: bringing them, unless that was refused before. */
export const offerWithoutStash = (before: SwitchOffer, files: readonly string[]): SwitchOffer =>
  before.kind === "only-stash" || before.kind === "nothing" ? { kind: "nothing", files, because: "not-kept" } : { kind: "only-bring", files };
