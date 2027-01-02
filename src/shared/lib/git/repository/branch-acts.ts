import type {
  AtConflict,
  BranchActOffer,
  BranchesDeleted,
  BranchesRestored,
  BranchMerged,
  BranchRefusal,
  BranchRenamed,
  BranchStart,
  BranchSwitched,
  BranchTip,
  ChangesGo,
  FoundAside,
  Here,
  LeftBranch,
  MergeFrom,
  MergeLooked,
  MergeUndone,
  MergeUndoInput,
  StashDropped,
  StashMade,
  StashRestored,
  StashReturned,
  SwitchTo,
} from "@/shared/contract/branch-acts";
import { offer, press } from "@/shared/lib/atlas-client/act";
import { call, type Acts, type Sent } from "@/shared/lib/atlas-client/call";
import { withinAppWriteWindow } from "@/shared/lib/edit-provenance/app-write-windows";

export type { AtConflict, BranchMerged, BranchRefusal, BranchStart, BranchSwitched, BranchTip, ChangesGo, FoundAside, Here, LeftBranch, MergeFrom, MergeLooked, MergeUndone, StashDropped, StashMade, StashRestored, StashReturned, SwitchTo };

/**
 * What became of one press. `refused` and `failed` changed nothing: the first names the files or the branch,
 * `code` is a word of `failures`. After `unknown` nobody can tell, so the page reads the repository again.
 */
export type BranchAnswer<Did> = Did | { kind: "failed"; code: string } | { kind: "unknown" };

type BranchAct = keyof { [Name in keyof Acts as Acts[Name]["shown"] extends BranchActOffer ? Name : never]: Name };
type Offered<Name extends BranchAct> = ReturnType<typeof offer<Name>>;
type Did<Name extends BranchAct> = Acts[Name]["did"];
type Answer<Name extends BranchAct> = BranchAnswer<Did<Name> | { kind: "refused"; why: BranchRefusal }>;

/** An act that was looked at already. Nothing happens before it is called, and Rust looks again as it is. */
export type Prepared<Answered> = () => Promise<Answered>;

/** Makes a branch and goes to it. `seen` is what the page showed. */
export const prepareCreate = (vaultPath: string, asked: { name: string; start: BranchStart; seen: Here }): Prepared<BranchAnswer<BranchSwitched>> =>
  prepared(vaultPath, () => offer("branch_create", { vaultPath, ...asked }));
export const createBranch = (...asked: Parameters<typeof prepareCreate>) => prepareCreate(...asked)();

/** Goes to a local branch, or makes one of a remote here and follows it. */
export const prepareSwitch = (vaultPath: string, asked: { to: SwitchTo; changes: ChangesGo; seen: Here }): Prepared<BranchAnswer<BranchSwitched>> =>
  prepared(vaultPath, () => offer("branch_switch", { vaultPath, ...asked }));
export const switchBranch = (...asked: Parameters<typeof prepareSwitch>) => prepareSwitch(...asked)();

/** What a branch has that the checked-out one lacks, in at most five seconds a count: for a drag, before `lookAtMerge` has looked for a clash. */
export const countForMerge = (vaultPath: string, from: MergeFrom) => call("merge_count", { vaultPath, from });

/** What a merge into the checked-out branch would bring, and where it would stop. It starts no hook and changes nothing. */
export const lookAtMerge = (vaultPath: string, from: MergeFrom) => call("merge_look", { vaultPath, from });

/**
 * Merges as `git merge` does under the person's settings, hooks and signing included. `commit` and `seen` are those of
 * the look; `atConflict` is `stop-there` only where the person saw the files it stops at.
 */
export const mergeBranch = (vaultPath: string, asked: { from: MergeFrom; commit: string; atConflict: AtConflict; seen: Here }): Promise<BranchAnswer<BranchMerged>> =>
  act(vaultPath, () => offer("branch_merge", { vaultPath, ...asked }));

type Merged = Sent<Omit<MergeUndoInput, "vaultPath">>;

/**
 * The merge that was the checked-out branch's last move, read from the repository, so also after a restart; `against`
 * says why it cannot be taken back, and `null` that it can.
 */
export const lastMerge = (vaultPath: string) => call("merge_last", { vaultPath });

/** Takes the branch back to `before`, while the merge that made `commit` is the last thing that happened to it. */
export const undoMerge = (vaultPath: string, merged: Merged): Promise<BranchAnswer<MergeUndone>> => act(vaultPath, () => offer("merge_undo", { vaultPath, ...merged }));

/** `null` leaves the name to Git: the branch and its commit. */
export const makeStash = (vaultPath: string, message: string | null): Promise<BranchAnswer<StashMade>> => act(vaultPath, () => offer("stash_make", { vaultPath, message }));

/** Brings a stash back; `stash` is its commit here and below, since its place in the list moves. */
export const returnStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashReturned>> => act(vaultPath, () => offer("stash_return", { vaultPath, stash }));

export const dropStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashDropped>> => act(vaultPath, () => offer("stash_drop", { vaultPath, stash }));

/** Undoes a drop. */
export const restoreStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashRestored>> => act(vaultPath, () => offer("stash_restore", { vaultPath, stash }));

/**
 * Puts back what a press cut off by a crash had set aside, and tells of it; `act-busy` while another press is at
 * work. For the first read of a repository after a start: each act looks for itself.
 */
export const findSetAside = (vaultPath: string) => withinAppWriteWindow(vaultPath, () => call("set_aside_found", { vaultPath }));

/**
 * Takes the names of local branches away whose every commit the default branch has; one that is not as it was shown
 * stays and is named. Their settings stay, so `restoreBranches` gives back what they followed too.
 */
export const deleteBranches = (vaultPath: string, branches: BranchTip[]): Promise<BranchAnswer<BranchesDeleted>> => act(vaultPath, () => offer("branches_delete", { vaultPath, branches }));

/** Undoes that, for each name no branch has now. */
export const restoreBranches = (vaultPath: string, branches: BranchTip[]): Promise<BranchAnswer<BranchesRestored>> => act(vaultPath, () => offer("branches_restore", { vaultPath, branches }));

/** Gives a local branch another name. A remote's branch of the old name stays and is let go of; `follow` names the remote it was on, to follow it again on the way back. */
export const renameBranch = (vaultPath: string, branch: string, name: string, follow: string | null = null): Promise<BranchAnswer<BranchRenamed>> => act(vaultPath, () => offer("branch_rename", { vaultPath, branch, name, follow }));

/** Looks at once, for a press that may be made before the answer is there. */
function prepared<Name extends BranchAct>(vaultPath: string, look: () => Offered<Name>): Prepared<Answer<Name>> {
  let first: Offered<Name> | null = look();
  return () =>
    act(vaultPath, () => {
      const offered = first ?? look();
      first = null;
      return offered;
    });
}

/** `look` offers the act: its name stands there, where the compiler holds it. */
async function act<Name extends BranchAct>(vaultPath: string, look: () => Offered<Name>): Promise<Answer<Name>> {
  return withinAppWriteWindow(vaultPath, async () => {
    const first = await once(look);
    // It moved between the look and the change, and nothing was done: a second look says what stands against it.
    return "code" in first && first.code === "target-changed" ? once(look) : first;
  });
}

async function once<Name extends BranchAct>(look: () => Offered<Name>): Promise<Answer<Name>> {
  const offered = await look();
  if (offered.kind === "failed") return { kind: "failed", code: offered.failure.code };
  const shown: BranchActOffer = offered.value.shown;
  if (shown.kind === "refused") return shown;
  const pressed = await press(offered.value);
  if (pressed.kind === "failed") return { kind: "failed", code: pressed.failure.code };
  const became = pressed.kind === "ok" ? pressed.value[0] : undefined;
  if (became?.kind === "done") return became.did;
  return became?.kind === "not-done" ? { kind: "failed", code: became.failure.code } : { kind: "unknown" };
}
