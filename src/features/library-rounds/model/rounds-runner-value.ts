import type {
  MapCheckReading,
  MapCheckRun,
  MapCheckSchedule,
  RoundPassEntry,
  RoundPassOutcome,
  RoundRecord,
  RoundState,
  ScheduleRecord,
} from '@/entities/library-round';

export interface RecheckUndoOutcome {
  outcome: 'undone' | 'nothing' | 'gone' | 'held' | 'refused';
  undone: string[];
  skipped: string[];
  detail: string | null;
  /** When `held`: why Git cannot commit here now. */
  hold?: { reason: 'git' | 'branch'; detail: string } | null;
  /** The undo is committed but the run history refused its line, so the history still offers those documents. */
  unrecorded?: boolean;
}

export type RoundsStoreStatus = 'no-vault' | 'loading' | 'ok' | 'missing' | 'malformed' | 'unavailable';

export interface RoundUnrecorded {
  endedAt: string;
  outcome: RoundPassOutcome;
  files: string[];
}

/** The run ledger, once read: one that is still being read, or cannot be, never stands for an empty one. */
export type RunHistory =
  | { status: 'reading' }
  | { status: 'unread' }
  /** `newer` and `damaged` count lines this Atlas could not read, of any schedule: with one, no schedule is known to have never run. */
  | { status: 'read'; entries: readonly RoundPassEntry[]; newer: number; damaged: number };

/** Whether a guarded coding agent can take a turn. `unknown`: the check failed or could not tell; only `none` says there is none. */
export type AgentReadiness = 'checking' | 'unknown' | 'none' | 'ready';

/** `here`: `on` would attach on this computer, `waiting` is on in the folder and not allowed here, `off` is off in the folder. */
export interface ServiceRow {
  id: string;
  name: string;
  here: 'on' | 'waiting' | 'off';
}

/** The folder's connected services, once their list was read. */
export type ServiceList = { status: 'reading' } | { status: 'unread' } | { status: 'read'; rows: readonly ServiceRow[] };

export interface RoundsRunnerValue {
  /** Native folder only. `no-vault` in the browser and before a folder is open. */
  storeStatus: RoundsStoreStatus;
  state: RoundState | null;
  rounds: RoundRecord[];
  ledger: RunHistory;
  running: { roundId: string; roundName: string; startedAt: string; phase: 'checking' | 'agent' } | null;
  /** Without a `ready` agent a redraft or a service pass cannot run. */
  agent: AgentReadiness;
  agentLabel: string | null;
  /** The sheet offers only the services a pass can reach, and says why it offers none. */
  services: ServiceList;
  /** Whether the open folder sits in a Git repository, which a recheck needs; `null` until known. */
  inRepository: boolean | null;
  /** Bumps on every ledger or state write, so a screen can re-read without a folder watcher. */
  revision: number;
  /** None of these runs here, by the clock or by "Run now", whatever the folder's switch says. */
  notAllowedHere: ReadonlySet<string>;
  changedSinceAllowed: ReadonlySet<string>;
  unrecorded: ReadonlyMap<string, RoundUnrecorded>;
  allow(id: string): boolean;
  /** `startedNow` is false when another pass is running, so the screen must not promise an immediate pass. */
  save(round: RoundRecord): Promise<{ ok: boolean; startedNow: boolean }>;
  update(round: RoundRecord): Promise<boolean>;
  remove(id: string): Promise<boolean>;
  setEnabled(id: string, enabled: boolean): Promise<boolean>;
  runNow(id: string): void;
  /**
   * Puts back the documents a recheck run marked, or the given ones of them, and commits that.
   * `null` without a desktop folder or while another run is going.
   */
  undoRecheck(runId: string, paths?: readonly string[]): Promise<RecheckUndoOutcome | null>;
  refresh(): Promise<void>;
}

export interface MapCheckRunnerValue {
  /** Of `map-check-schedule.json`, read apart from `rounds.json`: one broken file stops only its own schedules. */
  storeStatus: RoundsStoreStatus;
  schedules: readonly MapCheckSchedule[];
  /** Every check in the ledger, oldest first, with counts and no findings. */
  runs: readonly MapCheckRun[];
  /** Schedules that are due and held back until this computer has room. */
  waiting: ReadonlySet<string>;
  /** By schedule id: the last run, when a file refused part of its record. */
  unrecorded: ReadonlyMap<string, { run: MapCheckRun; files: readonly string[] }>;
  /** The newest check that counts, which changes exactly when the result file does. */
  finishedId: string | null;
  /** Reads the last finished check and its findings from the folder; a new function for each folder. */
  readFinished(): Promise<MapCheckReading>;
}

/**
 * What the app-wide clock hands out. The actions that take an id work on a map check as on any other
 * schedule, and `running`, `notAllowedHere` and `changedSinceAllowed` include its id.
 */
export interface SchedulesRunnerValue extends RoundsRunnerValue {
  mapCheck: MapCheckRunnerValue;
  save(schedule: ScheduleRecord): Promise<{ ok: boolean; startedNow: boolean }>;
  /** A change of kind between a map check and another schedule moves it to the other file. */
  update(schedule: ScheduleRecord): Promise<boolean>;
}
