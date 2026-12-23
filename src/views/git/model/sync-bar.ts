import type { GitOperation, GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { GitRemoteState, RemoteAction } from "@/widgets/atlas-git-panel";

/**
 * What the Git bar says and which of its three presses can act, read from one status. Pure, so every
 * remote state is tested without a DOM.
 */

/** Why a press waits; the bar says it when the press is tried. */
export type WaitReason = "running" | "merging" | "stopped" | "detached" | "never-sent" | "no-upstream" | "nothing-to-pull" | "nothing-to-push" | "pull-first" | "unnamed";

export interface Press {
  waits: WaitReason | null;
  /** There is something to do here. */
  calls: boolean;
}

export type BarFact =
  | { kind: "stopped"; operation: GitOperation }
  | { kind: "clean" }
  | { kind: "to-pull"; count: number }
  | { kind: "to-push"; count: number }
  | { kind: "never-sent"; branch: string }
  | { kind: "no-upstream" }
  | { kind: "no-remote" };

export interface SyncBarInput {
  status: GitStatusResult;
  remoteState: GitRemoteState;
  /** Changed files of the whole repository; `null` before they are counted. */
  changedFiles: number | null;
  /** When the followed branch was last fetched; `null` when no fetch is on record, `undefined` when that is not known. */
  lastFetchMs: number | null | undefined;
  running: RemoteAction | null;
  /** The remote refused this commit because it holds others, which the last fetch did not know of. */
  remoteAhead?: boolean;
  /** Why a commit from the page holds the push back: see `pushHeldBy`. */
  commit?: "running" | "unnamed" | null;
}

export interface SyncBar {
  facts: BarFact[];
  /** `null` without a remote: the bar offers to connect one instead. */
  presses: Record<RemoteAction, Press> | null;
}

const ACTS: Press = { waits: null, calls: false };
const CALLS: Press = { waits: null, calls: true };
const waitsFor = (waits: WaitReason): Press => ({ waits, calls: false });

export function readSyncBar(input: SyncBarInput): SyncBar {
  const { status, remoteState, changedFiles, running } = input;
  const operation = status.operation ?? null;
  const tracking = remoteState === "tracking";
  const ahead = tracking ? status.ahead : null;
  const behind = tracking ? status.behind : null;

  const facts: BarFact[] = [];
  if (operation) facts.push({ kind: "stopped", operation });
  if (remoteState === "never-sent") facts.push({ kind: "never-sent", branch: status.branch ?? "" });
  if (remoteState === "unknown") facts.push({ kind: "no-upstream" });
  if (remoteState === "no-remote") facts.push({ kind: "no-remote" });
  if (changedFiles === 0) facts.push({ kind: "clean" });
  if (behind) facts.push({ kind: "to-pull", count: behind });
  if (ahead) facts.push({ kind: "to-push", count: ahead });
  if (remoteState === "no-remote") return { facts, presses: null };

  if (running) {
    const waits = waitsFor("running");
    return { facts, presses: { fetch: waits, pull: waits, push: waits } };
  }
  const fetch = tracking && input.lastFetchMs === null ? CALLS : ACTS;
  const held: WaitReason | null = operation
    ? operation === "merge" ? "merging" : "stopped"
    : remoteState === "detached"
      ? "detached"
      : remoteState === "unknown"
        ? "no-upstream"
        : null;
  if (held) return { facts, presses: { fetch, pull: waitsFor(held), push: waitsFor(held) } };
  const sends = (push: Press) => (input.commit && push.waits === null ? waitsFor(input.commit) : push);
  if (remoteState === "never-sent") return { facts, presses: { fetch, pull: waitsFor("never-sent"), push: sends(CALLS) } };

  // Counts Git could not read hold nothing back: the press itself finds out.
  if (behind === 0 && input.remoteAhead) return { facts, presses: { fetch, pull: CALLS, push: waitsFor("pull-first") } };
  const pull = behind === null ? ACTS : behind > 0 ? CALLS : waitsFor("nothing-to-pull");
  const push = behind ? waitsFor("pull-first") : ahead === null ? ACTS : ahead > 0 ? CALLS : waitsFor("nothing-to-push");
  return { facts, presses: { fetch, pull, push: sends(push) } };
}
