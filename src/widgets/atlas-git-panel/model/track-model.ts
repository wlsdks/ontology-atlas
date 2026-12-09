import type { StateShape } from "@/shared/ui/marks/state-mark";
import type { GitRemoteState, RemoteAction } from "../lib/remote-state";

/**
 * The track's model: where the work is and which press moves it, read from one status. Pure, so
 * the order rule and every remote state are tested without a DOM.
 *
 * Complexity: O(1). Every field is a constant number of comparisons on the counts; the marks a
 * station draws are capped (`markRun`), so nothing grows with the repository.
 */

/** The three places work can stand, in the order the track draws them. */
export type StationId = "pending" | "unpushed" | "remote";

export interface Station {
  id: StationId;
  /** `null` when the count is not known (a status without ahead/behind). */
  count: number | null;
  /** True when more exist than were read (`count` is a floor, drawn as `N+`). */
  atLeast: boolean;
  shape: StateShape;
  /** Nothing stands here now: a dashed station and a dashed zero mark. */
  zero: boolean;
}

/** The presses on the track. Fetch lives in the remote plate as "Check again". */
export type TransitionId = "commit" | "push" | "pull";

export interface Transition {
  id: TransitionId;
  /** A press that would do nothing or must wait: drawn, focusable, `aria-disabled`, never removed. */
  inactive: boolean;
  /** Why it is inactive, as a copy key, for `aria-describedby`; `null` while it can be pressed. */
  inactiveWhy: InactiveReason | null;
  /** Its place in the order the presses must run (1, 2, 3); `null` when the order is free. */
  order: number | null;
  /** This press is running now. */
  busy: boolean;
}

/**
 * Why a press waits. Pull and Push never wait on a zero count: the count is the last one read and
 * may be stale, so pressing is how to find out there is nothing to do.
 */
export type InactiveReason = "nothing-edited" | "busy" | "merge-in-progress" | "rebase-in-progress";

/** A merge or rebase git stopped in the middle of (`GitStatusResult.operation`). */
export type GitOperation = "merge" | "rebase";

/** What the remote plate says. */
export type PlateFact =
  | "same"
  | "send-receive"
  | "checking"
  | "pulling"
  | "pushing"
  | "no-remote"
  | "never-sent"
  | "detached"
  | "unknown"
  /** Tracking, but ahead or behind could not be read: nothing is claimed about the remote. */
  | "counts-unknown"
  | "merge-in-progress"
  | "rebase-in-progress";

/**
 * Push's caption, only when it says what the button cannot: wait for Pull, or this is the first
 * send. Where Push goes is already the remote plate beside it.
 */
export type PushCaption = "push-after-pull" | "first-send" | null;

export interface TrackInput {
  pendingCount: number;
  /** Commits on this computer the upstream lacks; `null` without an upstream. */
  ahead: number | null;
  /** Commits on the upstream this computer lacks, as of the last fetch; `null` without one. */
  behind: number | null;
  /**
   * Commits read into the list; stands in for `ahead` only where no remote exists, so every commit
   * is only here. With a remote but no upstream nothing is known about what it holds.
   */
  historyCount: number;
  historyHasMore: boolean;
  remoteState: GitRemoteState;
  remoteBusy: RemoteAction | null;
  committing: boolean;
  /** A merge or rebase in progress holds every press. */
  operation: GitOperation | null;
  /** A Fetch succeeded this session, so the counts are as of now rather than an older check. */
  checked: boolean;
}

export interface TrackModel {
  stations: { pending: Station; unpushed: Station; remote: Station | null };
  commit: Transition;
  /** `null` where there is no branch to send (detached, unknown): the plate states the fact. */
  push: Transition | null;
  /** `null` without an upstream: there is nothing to pull from. */
  pull: Transition | null;
  pushCaption: PushCaption;
  plate: PlateFact;
  /** The plate's counts come from a check before this session: worded "as of the last check". */
  plateStale: boolean;
  /** Nothing edited, nothing to send, nothing to receive: captions step back. */
  clean: boolean;
  /** Which lane carries a moving mark while a transfer runs. */
  packet: "inbound" | "outbound" | null;
}

export function buildTrackModel(input: TrackInput): TrackModel {
  const { pendingCount, remoteState, remoteBusy, committing, operation } = input;
  const tracking = remoteState === "tracking";
  const ahead = tracking ? input.ahead : null;
  const behind = tracking ? input.behind : null;
  const busy = remoteBusy !== null || committing;

  // Without any remote every commit read is only here; the list may hold more than it read. With a
  // remote but no upstream (never sent, detached, unknown) the split is not known.
  const noRemote = remoteState === "no-remote";
  const unpushedCount = tracking ? ahead : noRemote ? input.historyCount : null;
  const unpushedAtLeast = noRemote && input.historyHasMore;

  const stations: TrackModel["stations"] = {
    pending: station("pending", pendingCount, false, "hollow"),
    unpushed: station("unpushed", unpushedCount, unpushedAtLeast, "half"),
    remote: tracking ? station("remote", behind, false, "diamond") : null,
  };

  const knownBehind = behind ?? 0;
  const countsKnown = ahead !== null && behind !== null;
  const clean = pendingCount === 0 && tracking && ahead === 0 && behind === 0;
  const held = operation ? (`${operation}-in-progress` as const) : null;

  /*
   * Only one order is safe to number. Nothing committed waits to be sent, so Pull is a fast-forward:
   * Pull, then commit the edits on top, then Push. With commits on both sides Pull merges, and which
   * press comes first is the user's call, so no order is drawn.
   */
  const ordered = !busy && !held && tracking && ahead === 0 && knownBehind > 0 && pendingCount > 0;
  const pullOrder = ordered ? 1 : null;
  const commitOrder = ordered ? 2 : null;
  const pushOrder = ordered ? 3 : null;

  const commit: Transition = {
    id: "commit",
    busy: committing,
    order: commitOrder,
    ...inactive(held ?? (busy && !committing ? "busy" : pendingCount === 0 ? "nothing-edited" : null)),
  };

  const canSend = tracking || remoteState === "never-sent";
  const push: Transition | null = canSend
    ? {
        id: "push",
        busy: remoteBusy === "push",
        order: pushOrder,
        ...inactive(held ?? (busy && remoteBusy !== "push" ? "busy" : null)),
      }
    : null;

  const pull: Transition | null = tracking
    ? {
        id: "pull",
        busy: remoteBusy === "pull",
        order: pullOrder,
        ...inactive(held ?? (busy && remoteBusy !== "pull" ? "busy" : null)),
      }
    : null;

  const pushCaption: PushCaption = !canSend
    ? null
    : remoteState === "never-sent"
      ? "first-send"
      : clean
        ? null
        : knownBehind > 0 && !busy
          ? "push-after-pull"
          : null;

  const plate: PlateFact =
    remoteBusy === "fetch"
      ? "checking"
      : remoteBusy === "pull"
        ? "pulling"
        : remoteBusy === "push"
          ? "pushing"
          : held
            ? held
            : remoteState === "tracking"
              ? !countsKnown
                ? "counts-unknown"
                : ahead === 0 && behind === 0
                  ? "same"
                  : "send-receive"
              : remoteState;
  const plateStale = (plate === "same" || plate === "send-receive") && !input.checked;

  const packet = remoteBusy === "pull" ? "inbound" : remoteBusy === "push" ? "outbound" : null;

  return { stations, commit, push, pull, pushCaption, plate, plateStale, clean, packet };
}

function station(id: StationId, count: number | null, atLeast: boolean, shape: StateShape): Station {
  return { id, count, atLeast, shape, zero: count === 0 };
}

function inactive(reason: InactiveReason | null): Pick<Transition, "inactive" | "inactiveWhy"> {
  return { inactive: reason !== null, inactiveWhy: reason };
}

/**
 * How many marks a station draws for its count, and how many it folds into `+N`. A zero count
 * draws one dashed zero mark; an unknown count draws none.
 *
 * Complexity: O(1).
 */
export function markRun(count: number | null, cap: number): { shown: number; overflow: number } {
  if (count === null || count <= 0) return { shown: 0, overflow: 0 };
  const shown = Math.min(count, Math.max(1, cap));
  return { shown, overflow: count - shown };
}
