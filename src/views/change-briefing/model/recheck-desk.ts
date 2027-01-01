import { useMemo, useSyncExternalStore } from 'react';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { TurnWait } from '@/shared/lib/git/repository/turn-wait';
import type { ChangeSince, GitHold, ListedPart } from '@/shared/lib/git/tauri-recheck';
import type { RecheckRow } from './recheck';
import type { ChangesBehind, TierName } from './recheck-triage';
import type { NotBegun, SavedMeanwhile, SettledPress } from './recheck-settle';

/** Where a press was made, so its line and Undo stay there after its rows leave the list. */
export interface PressPlace {
  groupKey: string;
  tier: TierName;
  /** The group's title and meta as they read at the press. */
  title: string;
  meta: string;
}

/** A press that committed, kept under the row or group it was made from so its Undo stays there. */
export interface ScopedPress extends SettledPress, SavedMeanwhile {
  /** The row or group it was pressed on; one may be pressed more than once. */
  scope: string;
  /** The parts it marked; `rewritten` and `diskDiffers` are names of these. */
  names: string[];
  /** The rows it settled, so its Undo lists them at once. */
  listed: readonly RecheckRow[];
  place: PressPlace;
  /** The words changed too, not the mark alone. */
  isCorrected?: boolean;
}

/** What the last press or Undo from a row or group could not do. */
export type BoardNotice =
  | { kind: 'edited'; keys: string[]; unread: string[] }
  /** Its document holds an edit Git has not committed, or takes no mark. */
  | { kind: 'uncommitted' | 'unmarkable'; name: string }
  /** Its corrected words wait on the branch beside the default one. */
  | { kind: 'awaits-merge'; name: string }
  /** Told on the row itself, which may stand under another change by then. */
  | { kind: 'code-moved'; name: string }
  /** What is behind the row was read by the press itself, so it marked nothing. */
  | { kind: 'read-now'; name: string }
  | { kind: 'held'; reason: GitHold['reason']; detail: string }
  | { kind: 'head-moved' }
  | NotBegun
  /** The press or Undo runs, and another change of Atlas goes first. */
  | { kind: 'waits'; behind: TurnWait['behind'] }
  | { kind: 'refused'; detail: string }
  | { kind: 'failed'; detail: string }
  | { kind: 'undo-held'; reason: GitHold['reason']; detail: string }
  | { kind: 'undo-refused'; detail: string }
  | { kind: 'nothing-to-undo' };

/** What was pressed on one folder's list. A commit outlives the screen it was pressed on, so this does too. */
export interface DeskState {
  /** By press, each with its own Undo, in the order they committed. */
  presses: Readonly<Record<string, ScopedPress>>;
  /** By the scope of a press, or by the press an Undo could not take back. */
  notices: Readonly<Record<string, BoardNotice>>;
  /** Settled rows not to list, by `rowStand`, until one finished reading leaves them out too, or Git says their mark is not there. */
  hidden: ReadonlySet<string>;
  /** Scopes whose press, and presses whose Undo, is running or waits for its turn. */
  busy: ReadonlySet<string>;
  /** What each listed row stood on when it was listed, by its `rowStand`. */
  listed: ReadonlyMap<string, StandingRow>;
  /** Rows an Undo brought back that the last reading may not list yet. */
  returned: readonly RecheckRow[];
}

export interface StandingRow extends ChangesBehind {
  part: ListedPart;
  /** Every change behind the part, newest first; `null` when Git could not say. */
  commits: readonly ChangeSince[] | null;
  /** The document had an edit nobody committed then, which puts the commit it is compared from further back. */
  wasEdited?: boolean;
}

export interface RecheckDesk {
  read: () => DeskState;
  change: (next: (now: DeskState) => Partial<DeskState>) => void;
  subscribe: (listener: () => void) => () => void;
  /** Runs `work` once everything asked before it on this folder has ended. */
  inTurn: (work: () => Promise<void>) => Promise<void>;
}

const NOTHING_PRESSED: DeskState = { presses: {}, notices: {}, hidden: new Set(), busy: new Set(), listed: new Map(), returned: [] };

function newDesk(): RecheckDesk {
  let state = NOTHING_PRESSED;
  let last = Promise.resolve();
  const listeners = new Set<() => void>();
  return {
    inTurn: (work) => {
      const turn = last.then(work, work);
      last = turn;
      return turn;
    },
    read: () => state,
    change: (next) => {
      state = { ...state, ...next(state) };
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The one desk of `folder`, for as long as the app runs. */
function recheckDeskOf(folder: string): RecheckDesk {
  const key = `${folder}:recheck-desk`;
  const held = readArrivalMemory<RecheckDesk>(key);
  if (held) return held;
  const desk = newDesk();
  writeArrivalMemory(key, desk);
  return desk;
}

/** `folder` is its path on disk, which opening it again does not change. */
export function useRecheckDesk(folder: string): [RecheckDesk, DeskState] {
  const desk = useMemo(() => recheckDeskOf(folder), [folder]);
  return [desk, useSyncExternalStore(desk.subscribe, desk.read, desk.read)];
}
