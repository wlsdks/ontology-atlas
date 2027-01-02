import type { RowStanding } from '../../../model/talk/row-standing';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { needsChecks } from '../came/checks-seen';

/**
 * What the person has to look at themselves, since nothing tells Atlas of it: how the agent stands, or once it said
 * that it is done, whether it ran the checks.
 */
export type ToldStep = { /** `left`: its program closed without a word of its end. */ is: 'unknown' | 'left'; drewAtMs: number | null; changedAtMs: number | null } | { is: 'checks' };

const lastChangeOf = (changes: TaskChangesRead | null): number | null => {
  const times = changes?.kind === 'read' ? changes.files.flatMap(({ changedAt }) => (changedAt === null ? [] : [Date.parse(changedAt)])) : [];
  return times.length === 0 ? null : times.reduce((newest, at) => Math.max(newest, at));
};

/** Nothing tells that it rests, so what would be in the way of an agent at work waits. */
export const mayWork = (stands: RowStanding): boolean => stands.is === 'untold' && (stands.at === 'begins' || stands.at === 'runs');

/** `stands`: of a task with an agent other than Claude Code. */
export function toldStepOf(stands: RowStanding | null, changes: TaskChangesRead | null): ToldStep | null {
  if (stands?.is === 'untold' && (stands.at === 'runs' || stands.at === 'left')) return { is: stands.at === 'runs' ? 'unknown' : 'left', drewAtMs: stands.drewAtMs, changedAtMs: lastChangeOf(changes) };
  if (stands?.is === 'done' && changes?.kind === 'read' && changes.landed !== 'whole' && needsChecks(changes.files)) return { is: 'checks' };
  return null;
}
