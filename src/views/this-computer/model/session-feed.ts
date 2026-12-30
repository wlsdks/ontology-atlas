import type { CommitMade } from './commits';
import { doesOf, type SessionStep, type StepDoes } from './steps';

/** One line of what a session did: a step, or a run of reads or of changes to one file. */
export interface StepDeed {
  key: string;
  does: StepDoes;
  /** The run's newest. */
  newest: SessionStep;
  /** Other files the run read. */
  more: number;
}
export type Deed = StepDeed | { key: string; does: 'commit'; commit: CommitMade };

const fileOf = ({ step }: SessionStep) => step.line.words.join(' ');
const NOT_OVER = Number.MAX_SAFE_INTEGER;

/** `steps` and `commits` of one session as at most `most` deeds: what still runs first, then by when each ended. A failure and a step still asked stand alone. O(n log n). */
export function deedsOf(steps: readonly SessionStep[], most: number, commits: readonly CommitMade[] = []): Deed[] {
  const all = [
    ...steps.map((each) => ({ atMs: each.step.endedAtMs ?? NOT_OVER, each })),
    ...commits.map((commit) => ({ atMs: commit.atMs, commit })),
  ].sort((a, b) => b.atMs - a.atMs);
  const deeds: Deed[] = [];
  let run: { deed: StepDeed; files: Set<string> } | null = null;
  for (const one of all) {
    if ('commit' in one) {
      if (deeds.length === most) break;
      deeds.push({ key: `commit:${one.commit.hash}`, does: 'commit', commit: one.commit });
      run = null;
      continue;
    }
    const { each } = one;
    const does = doesOf(each.step.tool);
    const last = run?.deed;
    const isRun = run !== null && last !== undefined && last.does === does && !each.asked && !each.step.failed && !last.newest.asked && !last.newest.step.failed;
    if (isRun && (does === 'read' || (does === 'change' && run!.files.has(fileOf(each))))) {
      run!.files.add(fileOf(each));
      last.more = run!.files.size - 1;
      continue;
    }
    if (deeds.length === most) break;
    const deed: StepDeed = { key: `${each.subagent ?? 0}:${each.step.seq}`, does, newest: each, more: 0 };
    run = { deed, files: new Set([fileOf(each)]) };
    deeds.push(deed);
  }
  return deeds;
}
