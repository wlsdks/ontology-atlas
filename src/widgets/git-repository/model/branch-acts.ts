import type { Stash } from "@/shared/contract/git-history";
import type { StashKept } from "@/shared/contract/branch-acts";
import type { AgentHere } from "@/shared/lib/git/use-agents-here";
import type { BranchRefusal, Here, SwitchTo } from "@/shared/lib/git/repository/branch-acts";
import type { GitStatusResult } from "@/shared/lib/git/tauri-git";

import type { GitPlace } from "../lib/git-place";
import { folderMemory } from "./folder-memory";

/** Where a press wants to go: to a branch, or to a new one from another commit than the checked-out one. */
export type SwitchGoal = { kind: "switch"; to: SwitchTo } | { kind: "create"; name: string; commit: string };

export const branchOf = (goal: SwitchGoal): string => (goal.kind === "create" ? goal.name : goal.to.branch);

export interface AskedFile {
  path: string;
  added: number | null;
  removed: number | null;
}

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

/** `both` until something stands against a way; `files` are the ones it is about. */
export type SwitchOffer =
  | { kind: "both" }
  /** The other branch would write over them. */
  | { kind: "only-stash"; files: readonly string[] }
  /** A stash would not keep them as they are. */
  | { kind: "only-bring"; files: readonly string[] }
  /** In the way, and no stash holds them: `isIgnored` by Git, or not kept as they are. */
  | { kind: "nothing"; files: readonly string[]; isIgnored: boolean };

/** What the last act came to, said in the head of the place it opened. */
export type BranchSaid =
  /** `leftCommit` is on no branch now. `from` is where *Go back* leads; `null` from no branch. `files` came along, `stash` holds them otherwise. */
  | { kind: "switched"; branch: string; from: string | null; files: number; stash: string | null; isHookLeftOut: boolean; leftCommit: string | null }
  | { kind: "back"; branch: string; files: number }
  | { kind: "stashed"; stash: string; files: number; ended: StashEnd }
  | { kind: "popped"; files: number; message: string; kept: StashKept | null };

/** What the act around a stash came to: the stash was all of it, or a switch that did not follow or may not have. */
export type StashEnd = { kind: "made" } | { kind: "put-back" } | { kind: "not-switched"; changed: readonly string[] } | { kind: "unclear" } | { kind: "not-returned" };

export const placeOfSaid = (said: BranchSaid): GitPlace =>
  said.kind === "stashed" ? { kind: "stash", hash: said.stash } : said.kind === "popped" ? { kind: "changes" } : { kind: "branch", name: said.branch };

/** One deleted from the list, whose commit Git still has. */
export interface DroppedStash {
  stash: Stash;
  files: number;
}

export type BranchAct = "switch" | "create" | "stash" | "pop" | "drop" | "putBack";

interface BranchActsState {
  /** It ends in Rust whatever screen the person is on by then. */
  running: BranchAct | null;
  asked: SwitchQuestion | null;
  said: BranchSaid | null;
  dropped: readonly DroppedStash[];
}

/** For as long as the app runs, so a deleted stash can be put back until Atlas closes. */
export const branchActs = folderMemory<BranchActsState>("git-branch-acts", { running: null, asked: null, said: null, dropped: [] });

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
  if (ignored.length > 0) return { kind: "nothing", files: ignored, isIgnored: true };
  const files = [...changed, ...added];
  return before.kind === "only-bring" ? { kind: "nothing", files, isIgnored: false } : { kind: "only-stash", files };
}

/** What is left once a stash would not keep `files` as they are: bringing them, unless that was refused before. */
export const offerWithoutStash = (before: SwitchOffer, files: readonly string[]): SwitchOffer =>
  before.kind === "only-stash" || before.kind === "nothing" ? { kind: "nothing", files, isIgnored: false } : { kind: "only-bring", files };
