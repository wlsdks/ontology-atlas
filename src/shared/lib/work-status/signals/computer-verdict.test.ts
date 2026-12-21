import { describe, expect, it } from 'vitest';
import type { LoadRead, MacLoad, MemoryPressure, WorktreeLoad } from '../tauri-work-status';
import { FIRST_JUDGEMENT, FIT_SAMPLES, HOLD_SAMPLES, fitOf, nextJudgement, type ComputerJudgement, type ComputerVerdict } from './computer-verdict';

const CORES = 12;
const GB = 1024 ** 3;

const worktree = (cpuCores: number): WorktreeLoad => ({ memoryBytes: GB, cpuCores, groups: [], agentsElsewhere: [] });
const busyWorktrees = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [`w${index}`, worktree(0.5)]));

/** One good sample at `times` the cores' work over the last minute (and five). */
const at = (times: number, patch: Partial<MacLoad> = {}, worktrees: LoadRead['worktrees'] = {}): LoadRead => {
  const mac: MacLoad = {
    memoryUsedBytes: 30 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', cpuCores: 4, coreCount: CORES, gpuPercent: null,
    loadAverage1: times * CORES, loadAverage5: times * CORES, ...patch,
  };
  return { status: 'read', worktrees, outside: [], sessions: {}, mac };
};
const withPressure = (times: number, pressure: MemoryPressure) => at(times, { pressure });
const FAILED: LoadRead = { status: 'failed', worktrees: {}, outside: [], sessions: {}, mac: null };

/** Every verdict along `reads`, the first judged from `from`. */
function verdicts(reads: readonly LoadRead[], from: ComputerJudgement = FIRST_JUDGEMENT, gpuHeld = false): ComputerVerdict[] {
  const seen: ComputerVerdict[] = [];
  let judgement = from;
  for (const read of reads) {
    judgement = nextJudgement(judgement, read, gpuHeld);
    seen.push(judgement.verdict);
  }
  return seen;
}
const judgedAfter = (reads: readonly LoadRead[], from: ComputerJudgement = FIRST_JUDGEMENT, gpuHeld = false) =>
  reads.reduce((judgement, read) => nextJudgement(judgement, read, gpuHeld), from);
const repeat = (count: number, read: LoadRead) => Array.from({ length: count }, () => read);
/** The judgement after a first sample set the verdict at `times`. */
const startedAt = (times: number) => nextJudgement(FIRST_JUDGEMENT, at(times), false);
/** How many times the verdict rose a level along `seen`. */
const RANK: Record<ComputerVerdict, number> = { first: -1, unread: -1, calm: 0, busy: 1, over: 2 };
const rises = (seen: readonly ComputerVerdict[]) => seen.filter((verdict, index) => index > 0 && RANK[verdict] > RANK[seen[index - 1]!]).length;

describe('nextJudgement, the first sample', () => {
  it.each([
    [0.9, 'calm', null],
    [1.1, 'busy', 'queue'],
    [2.4, 'busy', 'queue'],
    [2.6, 'over', 'queue'],
    [2.2, 'busy', 'queue'],
    [1.9, 'busy', 'queue'],
  ] as const)('sets the verdict at once at %s times the cores', (times, verdict, cause) => {
    const judgement = startedAt(times);
    expect(judgement).toMatchObject({ verdict, cause });
    expect(judgement.queueTimes).toBeCloseTo(times);
  });

  it('sets busy from high memory pressure and overloaded from critical, whatever the queue', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, withPressure(0.2, 'warning'), false)).toMatchObject({ verdict: 'busy', cause: 'pressureHigh' });
    expect(nextJudgement(FIRST_JUDGEMENT, withPressure(0.2, 'critical'), false)).toMatchObject({ verdict: 'over', cause: 'pressureCritical' });
  });

  it('sets busy from the GPU line held for six reads', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, at(0.3), true)).toMatchObject({ verdict: 'busy', cause: 'gpu' });
  });

  it('judges from pressure alone when macOS gave no load average', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, at(0, { loadAverage1: null, loadAverage5: null }), false)).toMatchObject({ verdict: 'calm', queueTimes: null, fit: null });
  });
});

describe('nextJudgement, cores in use', () => {
  const withCores = (cpuCores: number | null, times = 0.4) => at(times, { cpuCores }, busyWorktrees(2));

  it('says busy at 90 % of the cores under a calm load average, names the cores and offers no fit', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, withCores(CORES * 0.9), false)).toMatchObject({ verdict: 'busy', cause: 'cores', fit: null });
    expect(nextJudgement(FIRST_JUDGEMENT, withCores(CORES * 0.89), false)).toMatchObject({ verdict: 'calm', cause: null });
  });

  it('judges the first cores figure at once, since macOS gives none with the first sample', () => {
    expect(verdicts([withCores(null), withCores(CORES * 0.98)])).toEqual(['calm', 'busy']);
  });

  it('after a calm cores figure rises only on the sixth full sample in a row', () => {
    const seen = verdicts([withCores(2), ...repeat(HOLD_SAMPLES, withCores(CORES))]);
    expect(seen).toEqual([...repeat(HOLD_SAMPLES, withCores(2)).map(() => 'calm'), 'busy']);
  });

  it('steps down only after six samples under 80 % of the cores', () => {
    const full = nextJudgement(FIRST_JUDGEMENT, withCores(CORES), false);
    expect(verdicts(repeat(HOLD_SAMPLES * 2, withCores(CORES * 0.85)), full).at(-1)).toBe('busy');
    const after = verdicts(repeat(HOLD_SAMPLES, withCores(CORES * 0.5)), full);
    expect(after.slice(0, -1)).not.toContain('calm');
    expect(after.at(-1)).toBe('calm');
  });

  it('offers no room for more on full cores whatever the cause, and still says how many are too many', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, withCores(CORES * 0.98, 1.1), false)).toMatchObject({ cause: 'queue', fit: null });
    expect(nextJudgement(FIRST_JUDGEMENT, at(0.6, { cpuCores: CORES, pressure: 'warning' }, busyWorktrees(2)), false)).toMatchObject({ cause: 'pressureHigh', fit: null });
    expect(nextJudgement(FIRST_JUDGEMENT, at(4, { cpuCores: CORES }, busyWorktrees(2)), false)).toMatchObject({ verdict: 'over', fit: 1 });
  });

  it('judges at once the cores figure that follows a gap, as when the page was hidden', () => {
    expect(verdicts([withCores(2), withCores(null), withCores(CORES * 0.98)])).toEqual(['calm', 'calm', 'busy']);
  });

  it('names no cause while it waits to step down with the cores already free', () => {
    const busy = nextJudgement(FIRST_JUDGEMENT, withCores(CORES, 1.2), false);
    expect(nextJudgement(busy, withCores(2, 0.7), false)).toMatchObject({ verdict: 'busy', cause: null });
    const over = nextJudgement(FIRST_JUDGEMENT, withPressure(0.2, 'critical'), false);
    expect(nextJudgement(over, withCores(2, 0.2), false)).toMatchObject({ verdict: 'over', cause: null });
  });

  it('keeps naming the queue while more work waits than the cores can run', () => {
    expect(nextJudgement(FIRST_JUDGEMENT, withCores(CORES, 2.6), false)).toMatchObject({ verdict: 'over', cause: 'queue' });
  });
});

describe('nextJudgement, after the first sample', () => {
  it.each([
    [0.9, 1.1, 'busy'],
    [0.9, 2.6, 'over'],
    [1.1, 2.6, 'over'],
    [2.2, 2.6, 'over'],
    [1.9, 2.6, 'over'],
  ] as const)('from %s rises at %s only on the sixth sample in a row', (start, times, verdict) => {
    const seen = verdicts(repeat(HOLD_SAMPLES, at(times)), startedAt(start));
    expect(seen.slice(0, HOLD_SAMPLES - 1)).not.toContain(verdict);
    expect(seen.at(-1)).toBe(verdict);
  });

  it('rises to the lowest level its six samples reached', () => {
    const seen = verdicts([...repeat(HOLD_SAMPLES - 1, at(2.6)), at(1.1)], startedAt(0.9));
    expect(seen.at(-1)).toBe('busy');
  });

  it('starts a rise over after a sample under the line', () => {
    const seen = verdicts([...repeat(HOLD_SAMPLES - 1, at(1.1)), at(0.9), ...repeat(HOLD_SAMPLES - 1, at(1.1))], startedAt(0.9));
    expect(seen).not.toContain('busy');
  });

  it.each([
    [1.1, 0.9, 'busy'],
    [2.6, 2.2, 'over'],
    [2.6, 2.4, 'over'],
  ] as const)('from %s holds its level at %s, between the rising and the falling lines', (start, times, verdict) => {
    expect(verdicts(repeat(120, at(times)), startedAt(start))).toEqual(Array.from({ length: 120 }, () => verdict));
  });

  it.each([
    [1.1, 0.7, 'calm'],
    [2.6, 1.9, 'busy'],
  ] as const)('from %s steps down at %s only on the sixth sample under the line', (start, times, verdict) => {
    const seen = verdicts(repeat(HOLD_SAMPLES, at(times)), startedAt(start));
    expect(seen.slice(0, HOLD_SAMPLES - 1)).not.toContain(verdict);
    expect(seen.at(-1)).toBe(verdict);
  });

  it('steps down from overloaded one level at a time', () => {
    const seen = verdicts(repeat(2 * HOLD_SAMPLES, at(0.3)), startedAt(2.6));
    expect(seen[HOLD_SAMPLES - 1]).toBe('busy');
    expect(seen.slice(0, 2 * HOLD_SAMPLES - 1)).not.toContain('calm');
    expect(seen.at(-1)).toBe('calm');
  });

  it('holds memory pressure for six samples before it moves the verdict either way', () => {
    const rising = verdicts(repeat(HOLD_SAMPLES, withPressure(0.3, 'critical')), startedAt(0.3));
    expect(rising.slice(0, HOLD_SAMPLES - 1)).toEqual(Array.from({ length: HOLD_SAMPLES - 1 }, () => 'calm'));
    expect(rising.at(-1)).toBe('over');
    const stillHigh = verdicts(repeat(60, withPressure(0.3, 'warning')), nextJudgement(FIRST_JUDGEMENT, withPressure(0.3, 'warning'), false));
    expect(stillHigh).not.toContain('calm');
    const easing = judgedAfter(repeat(HOLD_SAMPLES, withPressure(0.3, 'warning')), nextJudgement(FIRST_JUDGEMENT, withPressure(0.3, 'critical'), false));
    expect(easing).toMatchObject({ verdict: 'busy', cause: 'pressureHigh' });
  });

  it('says not read after a failed sample, keeps the level, and restarts the run toward a change', () => {
    const over = startedAt(2.6);
    const afterFailure = nextJudgement(over, FAILED, false);
    expect(afterFailure).toMatchObject({ verdict: 'unread', cause: null, queueTimes: null, fit: null });
    expect(verdicts([at(2.2)], afterFailure)).toEqual(['over']);
    const broken = verdicts([...repeat(HOLD_SAMPLES - 1, at(1.9)), FAILED, at(1.9)], over);
    expect(broken.at(-1)).toBe('over');
    expect(nextJudgement(FIRST_JUDGEMENT, FAILED, false).verdict).toBe('unread');
  });
});

describe('nextJudgement, a load swinging around 2.5 for ten minutes', () => {
  const TEN_MINUTES = 120;
  /** A deterministic generator of numbers in [0, 1). */
  const seeded = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const random = seeded(7);
  const swings: Record<string, (index: number) => number> = {
    'alternating 2.4 and 2.6': index => (index % 2 === 0 ? 2.4 : 2.6),
    'six over, six under, down to 2.1': index => (Math.floor(index / HOLD_SAMPLES) % 2 === 0 ? 2.6 : 2.1),
    'seven over, seven under, down to 2.05': index => (Math.floor(index / 7) % 2 === 0 ? 2.9 : 2.05),
    'a wave of 2.5 ± 0.45 every minute': index => 2.5 + 0.45 * Math.sin((index / 12) * 2 * Math.PI),
    'a wave of 2.5 ± 0.45 every three minutes': index => 2.5 + 0.45 * Math.sin((index / 36) * 2 * Math.PI),
    'noise between 2.01 and 2.99': () => 2.01 + 0.98 * random(),
  };

  it.each(Object.keys(swings))('rises at most once: %s', name => {
    const swing = swings[name]!;
    for (const start of [1.1, 2.2, 2.6]) {
      const seen = verdicts(Array.from({ length: TEN_MINUTES }, (_, index) => at(swing(index))), startedAt(start));
      expect(rises(seen), `from ${start}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('the fit', () => {
  it('says 8 worktrees at 34.3 on 12 cores fit about 6', () => {
    const judgement = nextJudgement(FIRST_JUDGEMENT, at(34.3 / CORES, {}, busyWorktrees(8)), false);
    expect(judgement).toMatchObject({ atWork: 8, fit: 6 });
  });

  it('counts a worktree at work from 0.1 core under an agent', () => {
    const judgement = nextJudgement(FIRST_JUDGEMENT, at(1, {}, { a: worktree(0.1), b: worktree(0.09), c: worktree(2) }), false);
    expect(judgement.atWork).toBe(2);
  });

  it('averages the worktrees at work over the last five minutes of samples', () => {
    const reads = [...repeat(FIT_SAMPLES, at(1, {}, busyWorktrees(2))), ...repeat(FIT_SAMPLES / 2, at(1, {}, busyWorktrees(8)))];
    // Half of the window at 2, half at 8: 5 worktrees, × 2.5 ÷ 1.0.
    expect(judgedAfter(reads)).toMatchObject({ atWork: 8, fit: 12 });
    expect(judgedAfter([...reads, ...repeat(FIT_SAMPLES / 2, at(1, {}, busyWorktrees(8)))]).fit).toBe(20);
  });

  it('uses the 5-minute load average, not the 1-minute one', () => {
    const judgement = nextJudgement(FIRST_JUDGEMENT, at(1, { loadAverage1: 6 * CORES, loadAverage5: 0.5 * CORES }, busyWorktrees(2)), false);
    expect(judgement.fit).toBe(10);
  });

  it('is at least 1, and absent without a 5-minute load average', () => {
    expect(fitOf([0, 1], 3)).toBe(1);
    expect(fitOf([1], 30)).toBe(1);
    expect(fitOf([4], null)).toBeNull();
    expect(fitOf([4], 0)).toBeNull();
  });

  it('makes no estimate when no worktree used CPU in the window', () => {
    expect(fitOf([0, 0, 0], 1)).toBeNull();
    expect(fitOf([2, 2], 1)).toBe(5);
  });

  it('keeps no failed sample in its average', () => {
    const reads = [at(1, {}, busyWorktrees(4)), FAILED, FAILED, at(1, {}, busyWorktrees(4))];
    expect(judgedAfter(reads).fit).toBe(10);
  });
});
