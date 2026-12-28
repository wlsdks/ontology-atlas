import type {
  BranchActOffer,
  BranchRefusal,
  BranchStart,
  BranchSwitched,
  ChangesGo,
  FoundAside,
  Here,
  NotSwitched,
  StashDropped,
  StashMade,
  StashRestored,
  StashReturned,
  SwitchTo,
} from "@/shared/contract/branch-acts";
import { offer, press } from "@/shared/lib/atlas-client/act";
import { call, type Acts } from "@/shared/lib/atlas-client/call";
import { withinAppWriteWindow } from "@/shared/lib/edit-provenance/app-write-windows";

export type { BranchRefusal, BranchStart, BranchSwitched, ChangesGo, FoundAside, Here, NotSwitched, StashDropped, StashMade, StashRestored, StashReturned, SwitchTo };

/**
 * What became of one press. `refused` and `failed` changed nothing: the first names the files or the branch,
 * `code` is a word of `failures`. After `unknown` nobody can tell, so the page reads the repository again.
 */
export type BranchAnswer<Did> = Did | { kind: "failed"; code: string } | { kind: "unknown" };

type BranchAct = keyof { [Name in keyof Acts as Acts[Name]["shown"] extends BranchActOffer ? Name : never]: Name };
type Offered<Name extends BranchAct> = ReturnType<typeof offer<Name>>;
type Did<Name extends BranchAct> = Acts[Name]["did"];
type Answer<Name extends BranchAct> = BranchAnswer<Did<Name> | { kind: "refused"; why: BranchRefusal }>;

/** Makes a branch and goes to it. `seen` is what the page showed. */
export const createBranch = (vaultPath: string, asked: { name: string; start: BranchStart; seen: Here }): Promise<BranchAnswer<BranchSwitched>> =>
  act(vaultPath, () => offer("branch_create", { vaultPath, ...asked }));

/** Goes to a local branch, or makes one of a remote here and follows it. */
export const switchBranch = (vaultPath: string, asked: { to: SwitchTo; changes: ChangesGo; seen: Here }): Promise<BranchAnswer<BranchSwitched>> =>
  act(vaultPath, () => offer("branch_switch", { vaultPath, ...asked }));

/** `null` leaves the name to Git: the branch and its commit. */
export const makeStash = (vaultPath: string, message: string | null): Promise<BranchAnswer<StashMade>> => act(vaultPath, () => offer("stash_make", { vaultPath, message }));

/** Brings a stash back; `stash` is its commit here and below, since its place in the list moves. */
export const returnStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashReturned>> => act(vaultPath, () => offer("stash_return", { vaultPath, stash }));

export const dropStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashDropped>> => act(vaultPath, () => offer("stash_drop", { vaultPath, stash }));

/** Undoes a drop. */
export const restoreStash = (vaultPath: string, stash: string): Promise<BranchAnswer<StashRestored>> => act(vaultPath, () => offer("stash_restore", { vaultPath, stash }));

/**
 * Puts back what a press cut off by a crash had set aside, and tells of it; `null` where nobody could look, as
 * while another press is at work. For the first read of a repository after a start: each act looks for itself.
 */
export const findSetAside = (vaultPath: string): Promise<FoundAside | null> =>
  withinAppWriteWindow(vaultPath, async () => {
    const reply = await call("set_aside_found", { vaultPath });
    return reply.kind === "ok" ? reply.value : null;
  });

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
