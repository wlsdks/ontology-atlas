import type {
  FixRecord,
  FixVerdict,
  PlaceId,
  WorkaroundPlace,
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
  /** Why the agent did not start (`startFailed`). */
  reason?: string;
  /** Atlas's judgment (`result`). */
  verdict?: FixVerdict;
}

/** The number of places the list and the map number. */
export const RANKED = 5;

/** The list's row: a place now, or a place as one past week counted it during the replay. */
export interface LensRow {
  id: PlaceId;
  conceptId: string | null;
  folder: string;
  count: number;
  rank: number;
  /** Growth over eight weeks; null when the place did not grow or the history is shorter. */
  growth: number | null;
}

export function placeOfId(id: PlaceId): { conceptId: string | null; folder: string } {
  return id.startsWith('concept:') ? { conceptId: id.slice('concept:'.length), folder: '' } : { conceptId: null, folder: id.slice('folder:'.length) };
}

/** Today's ranked places, in Rust's order. */
export function rowsNow(report: WorkaroundReport): LensRow[] {
  return report.places
    .filter((place): place is WorkaroundPlace & { rank: NonNullable<WorkaroundPlace['rank']> } => place.rank !== null)
    .map((place) => ({
      id: place.id,
      conceptId: place.conceptId,
      folder: place.folder,
      count: place.count,
      rank: place.rank,
      growth: place.countEightWeeksAgo !== null && place.count > place.countEightWeeksAgo ? place.count - place.countEightWeeksAgo : null,
    }));
}

/**
 * The places one past week counted, most first then by id: the order Rust ranks today's places in
 * (`workaround-count` `rank.rs`), applied to the counts the week already carries, so the replay
 * steps the list without asking Rust again.
 */
export function rowsOfWeek(report: WorkaroundReport, week: WorkaroundWeek): LensRow[] {
  const folderOf = new Map(report.places.map((place) => [place.id, place.folder]));
  return (Object.entries(week.byPlace) as [PlaceId, number][])
    .filter(([, count]) => count > 0)
    .sort(([a, countA], [b, countB]) => countB - countA || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, RANKED)
    .map(([id, count], index) => {
      const place = placeOfId(id);
      return { id, ...place, folder: place.folder || folderOf.get(id) || '', count, rank: index + 1, growth: null };
    });
}

/**
 * The strip is the lens's content when the list cannot fill its five rows: after a fall, what
 * moved is the twelve weeks, not the few places left.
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
  const fix = fixes.find((candidate) => candidate.placeId === placeId) ?? null;
  if (run) return { kind: 'run', run, fix: fix && fix.branch === run.branch ? fix : null };
  if (fix) return { kind: 'record', fix };
  return { kind: 'none' };
}

/** The verdict a fix shows: the run's while it is held in memory, else the one Rust listed. */
export function verdictOf(state: FixState): FixVerdict | null {
  if (state.kind === 'run') return state.run.phase === 'result' ? (state.run.verdict ?? state.fix?.verdict ?? null) : null;
  if (state.kind === 'record') return state.fix.verdict;
  return null;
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
