import { wholeGb, type CleanUpRow, type StayWord } from './clean-up-rows';

export type LaterWord = 'justUsed' | 'untold' | 'program' | 'agent' | 'terminal' | 'base';

export interface LaterRow {
  row: CleanUpRow;
  /** What has to end or happen first. */
  when: LaterWord;
  /** What it would give then; `null` where that is not known. */
  bytes: number | null;
}

/** Only its build cache would go. */
const OF_CACHE: Partial<Record<StayWord, LaterWord>> = { justUsed: 'justUsed', inUse: 'program', untold: 'untold' };
/** A merged worktree goes whole once whoever is in it left. */
const OF_MERGED: Partial<Record<StayWord, LaterWord>> = { agent: 'agent', terminal: 'terminal', program: 'program' };
const MOST = 4;

function laterOf(row: CleanUpRow): LaterRow | null {
  if (row.line?.kind !== 'word') return null;
  const { word } = row.line;
  const cache = OF_CACHE[word];
  if (cache) return { row, when: cache, bytes: row.parts?.stayingCacheBytes ?? null };
  const when = word === 'notSeenInBase' ? 'base' : row.isMerged ? OF_MERGED[word] : undefined;
  return when ? { row, when, bytes: row.bytes ?? null } : null;
}

/** The kept worktrees that give 1 GB or more once a condition ends, or an amount not known, the largest first. */
export const laterRowsOf = (kept: readonly CleanUpRow[]): LaterRow[] =>
  kept.flatMap((row) => laterOf(row) ?? []).filter(({ bytes }) => bytes === null || wholeGb(bytes) > 0).sort((a, b) => (b.bytes ?? b.row.bytes ?? 0) - (a.bytes ?? a.row.bytes ?? 0)).slice(0, MOST);
