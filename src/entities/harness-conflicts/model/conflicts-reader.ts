import { readHarnessConflicts, type HarnessConflictsRead } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** At most one comparison starts in this long, a person's press included (`surface-exceptions.md`). */
export const READ_INTERVAL_MS = 10_000;

/** A comparison that ended, as opposed to a state that says why there is none. */
export type ConflictsAnswer = Extract<HarnessConflictsRead, { state: 'read' }>;

export interface ConflictsState {
  /** The latest answer; `null` before the first. */
  answer: HarnessConflictsRead | null;
  /** The last comparison that ended, which stays on screen under a failed one. */
  last: ConflictsAnswer | null;
  /** The command itself was refused before any answer, so nothing says there is a second worktree. */
  refused: boolean;
  /** A comparison the person asked for has not ended yet. */
  again: boolean;
}

export const NOTHING_READ: ConflictsState = { answer: null, last: null, refused: false, again: false };

export interface ConflictsReader {
  readonly repository: string;
  snapshot(): ConflictsState;
  /** While nothing subscribes, nothing is read. */
  subscribe(listener: () => void): () => void;
  /** Compare now, or as soon as the interval allows; `again` also has Rust drop what it kept. */
  request(again?: boolean): void;
}

const isVisible = () => document.visibilityState === 'visible';
const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

/**
 * One repository's comparisons: one timer, one interval, and every answer older than the one shown
 * is dropped. Nothing starts while the window is hidden or no screen listens.
 */
export function createConflictsReader(repository: string): ConflictsReader {
  let state = NOTHING_READ;
  let startedAtMs = Number.NEGATIVE_INFINITY;
  let started = 0;
  let landed = 0;
  let timer: CancelDelay | undefined;
  let queued = false;
  const listeners = new Set<() => void>();

  const publish = (next: ConflictsState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const wanted = () => listeners.size > 0 && isVisible();

  const start = () => {
    const mine = ++started;
    startedAtMs = Date.now();
    queued = false;
    const asked = state.again;
    const land = (answer: HarnessConflictsRead, refused: boolean) => {
      if (mine < landed) return;
      landed = mine;
      const last = answer.state === 'read' ? answer : answer.state === 'failed' ? state.last : null;
      publish({
        answer,
        last,
        refused: refused && (state.answer === null || state.refused),
        again: asked ? false : state.again,
      });
      if (queued) request();
    };
    readHarnessConflicts(repository, asked).then(
      (answer) => {
        if (answer) land(answer, false);
      },
      () => land({ state: 'failed', repository: folderName(repository) }, true),
    );
  };

  function request(again = false) {
    if (!wanted()) return;
    if (again && !state.again) publish({ ...state, again: true });
    /* One automatic read at a time; a press may overtake a read that does not end. */
    if (!again && started > landed && timer === undefined) {
      queued = true;
      return;
    }
    if (timer !== undefined) return;
    const wait = startedAtMs + READ_INTERVAL_MS - Date.now();
    if (wait <= 0) return start();
    timer = pollAgain(() => {
      timer = undefined;
      if (wanted()) start();
      else if (state.again) publish({ ...state, again: false });
    }, wait);
  }

  return {
    repository,
    snapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    request,
  };
}

let held: ConflictsReader | null = null;

/**
 * The reader every screen shares, so moving from Workshop to Harness keeps the answer and the
 * interval. Only the latest repository's is held, in memory.
 */
export function conflictsReaderOf(repository: string): ConflictsReader {
  if (held?.repository !== repository) held = createConflictsReader(repository);
  return held;
}
