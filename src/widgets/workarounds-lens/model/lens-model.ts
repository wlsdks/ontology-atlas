import type {
  FixRecord,
  FixVerdict,
  PlaceId,
  WorkaroundReport,
  WorkaroundShape,
  WorkaroundWeek,
} from '@/shared/lib/workarounds';

/**
 * What the lens shows of one fix while its conversation runs and after Atlas judged it. The
 * fix loop (`features/workarounds-fix`) builds it; the branch is the fix's id. `placeId` and
 * `shape` are carried because a fix that failed to start leaves no `FixRecord` behind.
 */
export interface FixRunView {
  placeId: PlaceId;
  shape: WorkaroundShape;
  phase: 'working' | 'checking' | 'result' | 'stopped' | 'startFailed';
  /** The agent's display name, as the agent dock shows it. */
  agent: string;
  branch: string;
  minutes: number;
  /** The check the checking conversation runs (`checking`). */
  check?: string;
  /** Settings paths the fix's commit left out (`checking`, `result`). */
  leftOut?: readonly string[];
  /** Why the agent did not start (`startFailed`). */
  reason?: string;
  /** Atlas's judgment (`result`). */
  verdict?: FixVerdict;
  /** Sent back, it could not be: Atlas has no task to give a new conversation (`result`). */
  isTaskLost?: boolean;
  /** Its conversation can be opened: this app session holds one. */
  hasConversation?: boolean;
}

/** The number of places the list and the map number. */
export const RANKED = 5;

/** Why the code moved on: a lint rule was turned off, an error was ignored, or a wait stood in for the cause. */
export type WorkaroundKind = 'lint' | 'errors' | 'timing';

const KIND_ORDER: readonly WorkaroundKind[] = ['lint', 'errors', 'timing'];

const KIND_OF_SHAPE: Readonly<Record<WorkaroundShape, WorkaroundKind>> = {
  lintOff: 'lint',
  swallowed: 'errors',
  emptyCatch: 'errors',
  focusLater: 'timing',
  stateLater: 'timing',
  waitLayout: 'timing',
  waitStore: 'timing',
  retryFrames: 'timing',
};

/** Each kind's workarounds over every place, in a fixed order; a kind with none is left out. O(places × shapes). */
export function kindTotals(report: WorkaroundReport): { kind: WorkaroundKind; count: number }[] {
  const counts: Record<WorkaroundKind, number> = { lint: 0, errors: 0, timing: 0 };
  for (const place of report.places) for (const { shape, count } of place.shapes) counts[KIND_OF_SHAPE[shape]] += count;
  return KIND_ORDER.map((kind) => ({ kind, count: counts[kind] })).filter(({ count }) => count > 0);
}

/** The list's row: a place now, or a place as one past week counted it during the replay. */
export interface LensRow {
  id: PlaceId;
  conceptId: string | null;
  folder: string;
  count: number;
  /** Its number among the first five; null for a place after them. */
  rank: number | null;
}

export function placeOfId(id: PlaceId): { conceptId: string | null; folder: string } {
  return id.startsWith('concept:') ? { conceptId: id.slice('concept:'.length), folder: '' } : { conceptId: null, folder: id.slice('folder:'.length) };
}

/** Every place counted today, the ranked first, in Rust's order. */
export function rowsNow(report: WorkaroundReport): LensRow[] {
  return report.places.map((place) => ({
    id: place.id,
    conceptId: place.conceptId,
    folder: place.folder,
    count: place.count,
    rank: place.rank,
  }));
}

/**
 * Rust's rank order (`workaround-count` `rank.rs`): count down, then place id. Rust compares ids
 * as UTF-8 bytes and this as UTF-16 code units; the two orders differ only past U+FFFF, which no
 * concept id or repository folder Atlas reads holds.
 */
export function byRank(a: readonly [PlaceId, number], b: readonly [PlaceId, number]): number {
  return b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
}

/**
 * The places one past week counted, in Rust's rank order, applied to the counts the week already
 * carries, so the replay steps the list without asking Rust again.
 */
export function rowsOfWeek(report: WorkaroundReport, week: WorkaroundWeek): LensRow[] {
  const folderOf = new Map(report.places.map((place) => [place.id, place.folder]));
  return (Object.entries(week.byPlace) as [PlaceId, number][])
    .filter(([, count]) => count > 0)
    .sort(byRank)
    .map(([id, count], index) => {
      const place = placeOfId(id);
      return { id, ...place, folder: place.folder || folderOf.get(id) || '', count, rank: index < RANKED ? index + 1 : null };
    });
}

/** The twelve weeks' largest total and the first week that reached it. */
export function peakOf(weeks: readonly WorkaroundWeek[]): WorkaroundWeek | null {
  return weeks.reduce<WorkaroundWeek | null>((peak, week) => (peak === null || week.total > peak.total ? week : peak), null);
}

/** A repository path's last folder and what holds it: `src/views/change-briefing` → `change-briefing`, `src/views/`. */
export function splitFolder(folder: string): { name: string; parent: string } {
  const slash = folder.lastIndexOf('/');
  return slash < 0 ? { name: folder, parent: '' } : { name: folder.slice(slash + 1), parent: folder.slice(0, slash + 1) };
}

/**
 * The calm state: the list cannot fill its five rows, so after a fall what moved is the twelve
 * weeks, and the strip is the large element.
 */
export function isCalm(report: WorkaroundReport): boolean {
  return report.places.filter((place) => place.rank !== null).length < RANKED;
}

/** The week whose total moved most from the week before, latest on a tie; the replay ends there. */
export function weekOfLargestChange(weeks: readonly WorkaroundWeek[]): number {
  let best = weeks.length - 1;
  let bestChange = -1;
  for (let index = 1; index < weeks.length; index += 1) {
    const change = Math.abs(weeks[index]!.total - weeks[index - 1]!.total);
    if (change >= bestChange) {
      best = index;
      bestChange = change;
    }
  }
  return Math.max(best, 0);
}

/** The strip's scale: the twelve weeks' largest total, so a fall to zero reads as a fall. */
export function stripScale(weeks: readonly WorkaroundWeek[], now: number): number {
  return Math.max(1, now, ...weeks.map((week) => week.total));
}

export type ChangeDirection = 'up' | 'down' | 'same';

export function changeOver(now: number, before: number | null): { direction: ChangeDirection; amount: number } | null {
  if (before === null) return null;
  const amount = Math.abs(now - before);
  return { direction: now > before ? 'up' : now < before ? 'down' : 'same', amount };
}

/** What the inspector shows under a place's fix: the live run first, then the fix Git lists. */
export type FixState =
  | { kind: 'none' }
  | { kind: 'run'; run: FixRunView; fix: FixRecord | null }
  | { kind: 'record'; fix: FixRecord };

export function fixStateOf(placeId: PlaceId, fixes: readonly FixRecord[], runs: readonly FixRunView[]): FixState {
  const run = runs.find((candidate) => candidate.placeId === placeId) ?? null;
  const ofThePlace = fixes.filter((candidate) => candidate.placeId === placeId);
  const ofState = (wanted: FixRecord['state']) => ofThePlace.find(({ state }) => state === wanted);
  // One that stopped or lost its worktree never hides a fix that is under way or merged.
  const fix = ofState('starting') ?? ofState('open') ?? ofState('merged') ?? ofThePlace[0] ?? null;
  if (run) return { kind: 'run', run, fix: fix && fix.branch === run.branch ? fix : null };
  if (fix) return { kind: 'record', fix };
  return { kind: 'none' };
}

const NOT_HELD: FixVerdict = { kind: 'notRun', reason: 'restarted' };

/**
 * The verdict a fix shows: the run's while it is held in memory, else the one Rust listed. Without
 * either nobody is at work on it, whatever Git still holds of it.
 */
export function verdictOf(state: FixState): FixVerdict | null {
  if (state.kind === 'run') return state.run.phase === 'result' ? (state.run.verdict ?? state.fix?.verdict ?? null) : null;
  if (state.kind === 'record') return state.fix.verdict ?? (state.fix.state === 'open' ? NOT_HELD : null);
  return null;
}

/** What the list says of a place's fix in a word or two; the inspector says it in full. */
export type FixMark = 'working' | 'checking' | 'waitingMerge' | 'merged' | 'notCounted' | 'notCountedYet' | 'stopped' | 'notStarted' | 'worktreeGone';

const MARK_OF_PHASE = { working: 'working', checking: 'checking', stopped: 'stopped', startFailed: 'notStarted' } as const;

export function fixMarkOf(state: FixState): FixMark | null {
  if (state.kind === 'none') return null;
  if (state.kind === 'run' && state.run.phase !== 'result') return MARK_OF_PHASE[state.run.phase];
  if (state.fix?.state === 'merged') return 'merged';
  const verdict = verdictOf(state);
  if (state.fix?.state === 'worktreeGone' || verdict?.kind === 'worktreeGone') return 'worktreeGone';
  if (state.fix?.state === 'startStopped') return 'notStarted';
  // Atlas is starting it: nobody has judged anything yet.
  if (verdict === null) return 'working';
  if (verdict.kind === 'fixed') return 'waitingMerge';
  return verdict.kind === 'notRun' ? 'notCountedYet' : 'notCounted';
}

/** The workarounds counted fixed and still waiting to merge, for this week's cell. */
export function fixedWaiting(fixes: readonly FixRecord[], runs: readonly FixRunView[]): number {
  const verdicts = new Map<string, FixVerdict>();
  for (const fix of fixes) if (fix.state === 'open' && fix.verdict) verdicts.set(fix.branch, fix.verdict);
  for (const run of runs) if (run.phase === 'result' && run.verdict) verdicts.set(run.branch, run.verdict);
  const merged = new Set(fixes.filter((fix) => fix.state !== 'open').map((fix) => fix.branch));
  let total = 0;
  for (const [branch, verdict] of verdicts) if (!merged.has(branch) && verdict.kind === 'fixed') total += verdict.before - verdict.after;
  return total;
}

/** How many fewer a merged fix left this week, when its verdict is still held. */
export function mergedFewer(fixes: readonly FixRecord[]): number {
  return fixes.reduce((sum, fix) => (fix.state === 'merged' && fix.verdict?.kind === 'fixed' ? sum + fix.verdict.before - fix.verdict.after : sum), 0);
}

/** A fix counted fixed and not merged yet: its removed lines are struck where the inspector shows them. */
export function unmergedFixed(state: FixState): Extract<FixVerdict, { kind: 'fixed' }> | null {
  const verdict = verdictOf(state);
  const merged = state.kind !== 'none' && state.fix !== null && state.fix.state !== 'open';
  return verdict?.kind === 'fixed' && !merged ? verdict : null;
}
