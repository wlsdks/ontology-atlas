import { useMemo, useSyncExternalStore } from 'react';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { ListedPart } from '@/shared/lib/git/tauri-recheck';
import type { RecheckRow } from './recheck';
import type { TierName } from './recheck-triage';
import type { SettledPress } from './recheck-settle';

/** Where a press was made, so its line and Undo stay there after its rows leave the list. */
export interface PressPlace {
  groupKey: string;
  tier: TierName;
  /** The group's title and meta as they read at the press. */
  title: string;
  meta: string;
}

/** A press that committed, kept under the row or group it was made from so its Undo stays there. */
export interface ScopedPress extends SettledPress {
  /** The row or group it was pressed on; one may be pressed more than once. */
  scope: string;
  names: string[];
  /** Of those, the ones whose document a Git hook altered in the commit. */
  rewritten: string[];
  /** The rows it settled, so its Undo lists them at once. */
  listed: readonly RecheckRow[];
  place: PressPlace;
}

/** What the last press or Undo from a row or group could not do. */
export type BoardNotice =
  | { kind: 'edited'; keys: string[]; unread: string[] }
  /** Told on the row itself, which may stand under another change by then. */
  | { kind: 'code-moved'; name: string }
  | { kind: 'held'; reason: 'branch' | 'git'; detail: string }
  | { kind: 'head-moved' }
  | { kind: 'refused'; detail: string }
  | { kind: 'failed'; detail: string }
  | { kind: 'undo-refused'; detail: string };

/** What was pressed on one folder's list. A commit outlives the screen it was pressed on, so this does too. */
export interface DeskState {
  /** By press, each with its own Undo, in the order they committed. */
  presses: Readonly<Record<string, ScopedPress>>;
  /** By the scope of a press, or by the press an Undo could not take back. */
  notices: Readonly<Record<string, BoardNotice>>;
  /** Scopes whose press, and presses whose Undo, is running or waits for its turn. */
  busy: ReadonlySet<string>;
  /** What each listed row stood on when it was listed, by its `rowStand`. */
  listed: ReadonlyMap<string, StandingRow>;
  /** Rows an Undo brought back that the last reading may not list yet. */
  returned: readonly RecheckRow[];
}

export interface StandingRow {
  part: ListedPart;
  /** Every change of its code since its document was last checked only tidied it. */
  onlyTidied: boolean;
}

export interface RecheckDesk {
  read: () => DeskState;
  change: (next: (now: DeskState) => Partial<DeskState>) => void;
  subscribe: (listener: () => void) => () => void;
  /** Runs `work` once everything asked before it on this folder has ended. */
  inTurn: (work: () => Promise<void>) => Promise<void>;
}

const NOTHING_PRESSED: DeskState = { presses: {}, notices: {}, busy: new Set(), listed: new Map(), returned: [] };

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

/** The one desk of the folder `identity` names, for as long as the app runs. */
function recheckDeskOf(identity: string): RecheckDesk {
  const key = `${identity}:recheck-desk`;
  const held = readArrivalMemory<RecheckDesk>(key);
  if (held) return held;
  const desk = newDesk();
  writeArrivalMemory(key, desk);
  return desk;
}

export function useRecheckDesk(identity: string): [RecheckDesk, DeskState] {
  const desk = useMemo(() => recheckDeskOf(identity), [identity]);
  return [desk, useSyncExternalStore(desk.subscribe, desk.read, desk.read)];
}
