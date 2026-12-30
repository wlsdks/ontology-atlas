import { doesOf, type SessionStep, type StepDoes } from './steps';

/** One line of what a session did: a step, or a run of reads or of changes to one file. */
export interface Deed {
  key: string;
  does: StepDoes;
  /** The run's newest. */
  newest: SessionStep;
  /** Other files the run read. */
  more: number;
}

const fileOf = ({ step }: SessionStep) => step.line.words.join(' ');

/** `steps` of one session, newest first, as at most `most` deeds. A failure and a step still asked stand alone. O(steps). */
export function deedsOf(steps: readonly SessionStep[], most: number): Deed[] {
  const deeds: (Deed & { files: Set<string> })[] = [];
  for (const each of steps) {
    const does = doesOf(each.step.tool);
    const last = deeds.at(-1);
    const isRun = last !== undefined && last.does === does && !each.asked && !each.step.failed && !last.newest.asked && !last.newest.step.failed;
    if (isRun && (does === 'read' || (does === 'change' && last.files.has(fileOf(each))))) {
      last.files.add(fileOf(each));
      last.more = last.files.size - 1;
      continue;
    }
    if (deeds.length === most) break;
    deeds.push({ key: `${each.subagent ?? 0}:${each.step.seq}`, does, newest: each, more: 0, files: new Set([fileOf(each)]) });
  }
  return deeds;
}
