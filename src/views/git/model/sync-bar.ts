import type { GitOperation, GitStatusResult } from "@/shared/lib/git/tauri-git";
import type { GitRemoteState, RemoteAction } from "@/widgets/atlas-git-panel";

/**
 * What the Git bar says and which of its three presses can act, read from one status. Pure, so every
 * remote state is tested without a DOM.
 */

/** Why a press waits; the bar says it when the press is tried. */
export type WaitReason = "running" | "merging" | "stopped" | "detached" | "never-sent" | "no-upstream" | "nothing-to-push" | "pull-first" | "unnamed";

export interface Press {
  waits: WaitReason | null;
  /** There is something to do here. */
  calls: boolean;
  /** Commits it would bring or send, as of the last fetch; 0 where Git gives no count. */
  count: number;
}

export type BarFact =
  | { kind: "stopped"; operation: GitOperation }
  | { kind: "never-sent"; branch: string }
  | { kind: "no-upstream" }
  | { kind: "no-remote" };

export interface SyncBarInput {
  status: GitStatusResult;
  remoteState: GitRemoteState;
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

type Standing = Omit<Press, "count">;
const ACTS: Standing = { waits: null, calls: false };
const CALLS: Standing = { waits: null, calls: true };
const waitsFor = (waits: WaitReason): Standing => ({ waits, calls: false });

export function readSyncBar(input: SyncBarInput): SyncBar {
  const { status, remoteState, running } = input;
  const operation = status.operation ?? null;
  const tracking = remoteState === "tracking";
  const ahead = tracking ? status.ahead : null;
  const behind = tracking ? status.behind : null;

  const facts: BarFact[] = [];
  if (operation) facts.push({ kind: "stopped", operation });
  if (remoteState === "never-sent") facts.push({ kind: "never-sent", branch: status.branch ?? "" });
  if (remoteState === "unknown") facts.push({ kind: "no-upstream" });
  if (remoteState === "no-remote") facts.push({ kind: "no-remote" });
  if (remoteState === "no-remote") return { facts, presses: null };

  const counted = (fetch: Standing, pull: Standing, push: Standing): SyncBar => ({
    facts,
    presses: { fetch: { ...fetch, count: 0 }, pull: { ...pull, count: behind ?? 0 }, push: { ...push, count: ahead ?? 0 } },
  });
  if (running) {
    const waits = waitsFor("running");
    return counted(waits, waits, waits);
  }
  const fetch = tracking && input.lastFetchMs === null ? CALLS : ACTS;
  const held: WaitReason | null = operation
    ? operation === "merge" ? "merging" : "stopped"
    : remoteState === "detached"
      ? "detached"
      : remoteState === "unknown"
        ? "no-upstream"
        : null;
  if (held) return counted(fetch, waitsFor(held), waitsFor(held));
  const sends = (push: Standing) => (input.commit && push.waits === null ? waitsFor(input.commit) : push);
  if (remoteState === "never-sent") return counted(fetch, waitsFor("never-sent"), sends(CALLS));

  // Counts Git could not read hold nothing back: the press itself finds out.
  if (behind === 0 && input.remoteAhead) return counted(fetch, CALLS, waitsFor("pull-first"));
  // The count is of the last fetch, and Pull asks the remote itself.
  const pull = behind ? CALLS : ACTS;
  const push = behind ? waitsFor("pull-first") : ahead === null ? ACTS : ahead > 0 ? CALLS : waitsFor("nothing-to-push");
  return counted(fetch, pull, sends(push));
}
