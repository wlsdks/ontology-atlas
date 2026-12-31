import type { MappingRun } from './mapping-run';
import type { MeaningRun } from './meaning-run';
import { isScheduledActive, type ScheduledRun, type ScheduledStage } from './scheduled-run';
import { isTurnActive, type TurnRun } from './turn-run';
import type { WorkRun } from './work-run';

interface RunOfKind {
  check: WorkRun;
  scheduled: ScheduledRun;
  turn: TurnRun;
  meaning: MeaningRun;
  mapping: MappingRun;
}

type RunKind = keyof RunOfKind;

export type SeatRun = { [Kind in RunKind]: { kind: Kind; key: string; run: RunOfKind[Kind] } }[RunKind];

export type WorkRunDoor = 'results' | 'conversation';

export type TurnDoor = { turnId: number; kind: 'conversation' } | { turnId: number; kind: 'page'; page: string };

/** The conversations one mapping run sent its requests in, oldest first. */
export interface MappingRunSessions {
  runId: number;
  sessionIds: readonly string[];
}

export interface WorkRunSnapshot {
  /** Every run the session holds, keyed by `check:<id>` or `scheduled:<ledger id>`, in start order. */
  runs: ReadonlyMap<string, SeatRun>;
  run: WorkRun | null;
  /** The open folder; a scheduled run of another folder is never shown. */
  folder: string | null;
  /** The open folder's root path on disk, the identity a mapping run carries; null without one. */
  folderRoot: string | null;
  /** The folder whose Check results stage is on screen; the check's card stands down for it. */
  stageFolder: string | null;
  /** Automations is on screen, the stage of every scheduled run. */
  scheduledStage: ScheduledStage | null;
  /** The open folder's meaning stage (the Wiki desk's meaning line) is on screen. */
  meaningStage: boolean;
  turnStage: string | null;
  /** The `chatWaits` keys of the requests Running shows and answers: an asking card for one stands down. */
  waitsShown: ReadonlySet<string>;
  /** The folder whose map conversation shows the mapping row; that folder's mapping card stands down. */
  mappingStage: string | null;
  /** The agent conversations each mapping run of this launch sent its requests in, oldest first; kept after its card closes. */
  mappingSessions: ReadonlyArray<MappingRunSessions>;
  door: { runId: number; kind: WorkRunDoor } | null;
  turnDoor: TurnDoor | null;
}

const NO_RUNS: ReadonlyMap<string, SeatRun> = new Map();
const NO_WAIT_KEYS: ReadonlySet<string> = new Set();
const EMPTY: WorkRunSnapshot = {
  runs: NO_RUNS, run: null, folder: null, folderRoot: null, stageFolder: null, scheduledStage: null, meaningStage: false,
  turnStage: null, waitsShown: NO_WAIT_KEYS, mappingStage: null, mappingSessions: [], door: null, turnDoor: null,
};

let snapshot: WorkRunSnapshot = EMPTY;
const listeners = new Set<() => void>();

export const checkKey = (id: number) => `check:${id}`;
export const scheduledKey = (id: string) => `scheduled:${id}`;
/** One meaning run per folder: another folder's stays as it was left until that folder opens again. */
export const meaningKey = (folder: string) => `meaning:${folder}`;
export const turnKey = (id: number) => `turn:${id}`;
/** One mapping run per folder; nothing of it is persisted. */
export const mappingKey = (folder: string) => `mapping:${folder}`;

function checkOf(runs: ReadonlyMap<string, SeatRun>): WorkRun | null {
  for (const entry of runs.values()) if (entry.kind === 'check') return entry.run;
  return null;
}

export function publish(next: Partial<WorkRunSnapshot>) {
  const merged = { ...snapshot, ...next };
  if (next.runs) merged.run = checkOf(next.runs);
  const same = merged.runs === snapshot.runs && merged.folder === snapshot.folder && merged.folderRoot === snapshot.folderRoot && merged.stageFolder === snapshot.stageFolder
    && merged.scheduledStage === snapshot.scheduledStage && merged.meaningStage === snapshot.meaningStage
    && merged.door === snapshot.door && merged.turnStage === snapshot.turnStage && merged.waitsShown === snapshot.waitsShown && merged.turnDoor === snapshot.turnDoor
    && merged.mappingStage === snapshot.mappingStage && merged.mappingSessions === snapshot.mappingSessions;
  if (same) return;
  snapshot = merged;
  listeners.forEach((listener) => listener());
}

export function withEntry(entry: SeatRun): ReadonlyMap<string, SeatRun> {
  const runs = new Map(snapshot.runs);
  runs.set(entry.key, entry);
  return runs;
}

/** Per kind, the run an entry holds, `null` for another kind's, and the entry a changed run goes back in. */
const SEATS: { [Kind in RunKind]: { runIn: (entry: SeatRun) => RunOfKind[Kind] | null; entryOf: (key: string, run: RunOfKind[Kind]) => SeatRun } } = {
  check: { runIn: (entry) => (entry.kind === 'check' ? entry.run : null), entryOf: (key, run) => ({ kind: 'check', key, run }) },
  scheduled: { runIn: (entry) => (entry.kind === 'scheduled' ? entry.run : null), entryOf: (key, run) => ({ kind: 'scheduled', key, run }) },
  turn: { runIn: (entry) => (entry.kind === 'turn' ? entry.run : null), entryOf: (key, run) => ({ kind: 'turn', key, run }) },
  meaning: { runIn: (entry) => (entry.kind === 'meaning' ? entry.run : null), entryOf: (key, run) => ({ kind: 'meaning', key, run }) },
  mapping: { runIn: (entry) => (entry.kind === 'mapping' ? entry.run : null), entryOf: (key, run) => ({ kind: 'mapping', key, run }) },
};

/** The run as it stands after `update`; `null` where no run of that kind has the key. */
export function changeRun<Kind extends RunKind>(kind: Kind, key: string, update: (run: RunOfKind[Kind]) => RunOfKind[Kind]): RunOfKind[Kind] | null {
  const { runIn, entryOf } = SEATS[kind];
  const entry = snapshot.runs.get(key);
  const run = entry ? runIn(entry) : null;
  if (run === null) return null;
  const next = update(run);
  if (next !== run) publish({ runs: withEntry(entryOf(key, next)) });
  return next;
}

/** One publish for them all, and none where no run changed. */
export function changeEveryRun<Kind extends RunKind>(kind: Kind, update: (run: RunOfKind[Kind]) => RunOfKind[Kind]) {
  const { runIn, entryOf } = SEATS[kind];
  let runs: Map<string, SeatRun> | null = null;
  for (const entry of snapshot.runs.values()) {
    const run = runIn(entry);
    if (run === null) continue;
    const next = update(run);
    if (next === run) continue;
    runs ??= new Map(snapshot.runs);
    runs.set(entry.key, entryOf(entry.key, next));
  }
  if (runs) publish({ runs });
}

function settledPast(entry: SeatRun): boolean {
  if (entry.kind === 'turn') return !isTurnActive(entry.run) && entry.run.card === 'closed' && !entry.run.unseen;
  return entry.kind === 'scheduled' && !isScheduledActive(entry.run) && entry.run.card === 'closed' && !entry.run.unseen;
}

/** Drops the runs with nothing left to say, but each conversation's latest turn: its door still opens that conversation. */
export function withoutPast(runs: ReadonlyMap<string, SeatRun>): Map<string, SeatRun> {
  const latest = new Map<string, string>();
  for (const entry of runs.values()) if (entry.kind === 'turn') latest.set(entry.run.owner, entry.key);
  return new Map([...runs].filter(([key, entry]) => !settledPast(entry) || (entry.kind === 'turn' && latest.get(entry.run.owner) === key)));
}

export const readRuns = () => snapshot;
export const readNoRuns = () => EMPTY;

export function subscribeToRuns(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearRuns() {
  snapshot = EMPTY;
  listeners.forEach((listener) => listener());
}
