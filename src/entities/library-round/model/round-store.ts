import {
  type MapCheckSchedule,
  type RoundRecord,
  type RoundState,
  type RoundStateParse,
  type ScheduleRecord,
  emptyRoundState,
  parseMapCheckState,
  parseRoundState,
  serializeRoundState,
} from './round-record';
import { retryOnceIfChanged } from '@/shared/lib/vault-folder/checked-save';
import { type SidecarFile, openSharedSidecarFile } from '@/shared/lib/vault-folder/sidecar-file';

/**
 * `.ontology-atlas/rounds.json` and `map-check-schedule.json`, local to this Mac. Like
 * `connector-store.ts`, every mutation re-reads first and a malformed file is never overwritten.
 */

const ROUNDS_VAULT_FILE = 'rounds.json';
const MAP_CHECK_SCHEDULE_FILE = 'map-check-schedule.json';

type RoundReadResult<Schedule extends ScheduleRecord> = {
  status: 'ok' | 'missing' | 'malformed' | 'unavailable';
  state: RoundState<Schedule>;
};

type RoundWriteResult<Schedule extends ScheduleRecord> = {
  status: 'saved' | 'blocked_malformed' | 'blocked_unavailable' | 'write_failed';
  state: RoundState<Schedule>;
};

export interface RoundStore<Schedule extends ScheduleRecord = RoundRecord> {
  read(): Promise<RoundReadResult<Schedule>>;
  /** Replaces the whole state; every mutation replaces what was just read. */
  save(state: RoundState<Schedule>): Promise<RoundWriteResult<Schedule>>;
  upsert(round: Schedule): Promise<RoundWriteResult<Schedule>>;
  remove(id: string): Promise<RoundWriteResult<Schedule>>;
  /** Re-reads first; an unknown id saves unchanged. */
  patch(id: string, change: Partial<Schedule> | ((current: Schedule) => Partial<Schedule>)): Promise<RoundWriteResult<Schedule>>;
  /** Records when the window went hidden, unless an absence is open. */
  markAway(at: string): Promise<RoundWriteResult<Schedule>>;
  /** Closes the open absence into `lastAway`; none open saves unchanged. */
  markBack(at: string): Promise<RoundWriteResult<Schedule>>;
}

/** The newest moment the state proves the app was awake; an older `awayFrom` is stale. */
function lastKnownActivity(state: RoundState<ScheduleRecord>): number | null {
  let latest: number | null = null;
  const consider = (value: string | undefined) => {
    if (!value) return;
    const at = Date.parse(value);
    if (Number.isFinite(at) && (latest === null || at > latest)) latest = at;
  };
  for (const round of state.rounds) consider(round.lastPassAt);
  consider(state.lastAway?.to);
  return latest;
}

/** An on-disk absence starts no earlier than the app was last awake. */
function clampAbsenceStart(state: RoundState<ScheduleRecord>, awayFrom: string, at: string, bornAt: number): string {
  const opened = Date.parse(awayFrom);
  const floor = lastKnownActivity(state) ?? bornAt;
  if (Number.isFinite(opened) && opened >= floor) return awayFrom;
  const returned = Date.parse(at);
  // An absence never ends before it starts, whatever the two clocks say.
  return new Date(Number.isFinite(returned) ? Math.min(floor, returned) : floor).toISOString();
}

export function createRoundStore(file: SidecarFile): RoundStore {
  return createScheduleStore(file, parseRoundState);
}

export function createMapCheckStore(file: SidecarFile): RoundStore<MapCheckSchedule> {
  return createScheduleStore(file, parseMapCheckState);
}

function createScheduleStore<Schedule extends ScheduleRecord>(
  file: SidecarFile,
  parse: (text: string | null) => RoundStateParse<Schedule>,
): RoundStore<Schedule> {
  /* An `awayFrom` this process did not write may be left by a crash, so its start is clamped;
   * one opened here is exact. */
  const bornAt = Date.now();
  let openedHere = false;

  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  };

  const readCurrent = async (): Promise<RoundReadResult<Schedule>> => {
    let text: string | null;
    try {
      text = await file.read();
    } catch {
      return { status: 'unavailable', state: emptyRoundState() };
    }
    return parse(text);
  };

  const mutate = (change: (state: RoundState<Schedule>) => RoundState<Schedule>): Promise<RoundWriteResult<Schedule>> =>
    enqueue(async () => {
      let state: RoundState<Schedule> = emptyRoundState();
      const readAndWrite = async (): Promise<RoundWriteResult<Schedule>> => {
        const current = await readCurrent();
        state = current.state;
        if (current.status === 'malformed') return { status: 'blocked_malformed', state };
        if (current.status === 'unavailable') return { status: 'blocked_unavailable', state };
        state = change(current.state);
        // A change that keeps the state writes nothing: the folder gains no file for it.
        if (state !== current.state) await file.write(serializeRoundState(state));
        return { status: 'saved', state };
      };
      return retryOnceIfChanged(readAndWrite).catch(() => ({ status: 'write_failed', state }));
    });

  return {
    read: () => enqueue(readCurrent),
    save: (state) => mutate(() => state),
    upsert: (round) =>
      mutate((state) => {
        const index = state.rounds.findIndex((entry) => entry.id === round.id);
        const rounds = index < 0 ? [...state.rounds, round] : state.rounds.map((entry, i) => (i === index ? round : entry));
        return { ...state, rounds };
      }),
    remove: (id) => mutate((state) => ({ ...state, rounds: state.rounds.filter((entry) => entry.id !== id) })),
    patch: (id, change) =>
      mutate((state) => ({
        ...state,
        rounds: state.rounds.map((entry) => (entry.id === id ? { ...entry, ...(typeof change === 'function' ? change(entry) : change), id } : entry)),
      })),
    markAway: (at) =>
      mutate((state) => {
        if (state.awayFrom || state.rounds.length === 0) return state;
        openedHere = true;
        return { ...state, awayFrom: at };
      }),
    markBack: (at) =>
      mutate((state) => {
        if (!state.awayFrom) return state;
        const from = openedHere ? state.awayFrom : clampAbsenceStart(state, state.awayFrom, at, bornAt);
        openedHere = false;
        const next: RoundState<Schedule> = { ...state, lastAway: { from, to: at } };
        delete next.awayFrom;
        return next;
      }),
  };
}

export function createMemoryRoundStore(seed: string | null = null): RoundStore & { text(): string | null } {
  let text = seed;
  const store = createRoundStore({
    read: async () => text,
    write: async (next) => {
      text = next;
    },
  });
  return { ...store, text: () => text };
}

export function createVaultFileRoundStore(handle: FileSystemDirectoryHandle): RoundStore {
  return createRoundStore(openSharedSidecarFile(handle, ROUNDS_VAULT_FILE));
}

export function createVaultFileMapCheckStore(handle: FileSystemDirectoryHandle): RoundStore<MapCheckSchedule> {
  return createMapCheckStore(openSharedSidecarFile(handle, MAP_CHECK_SCHEDULE_FILE));
}
