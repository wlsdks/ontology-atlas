import type { CheckRun, ChecksSeen, Report, ReportAsked, ReportLine, Section, TaskEnd, WhatCame } from '@/shared/contract/task-asks';

export const lineOf = (text: string, names: ReportLine['names'] = []): ReportLine => ({ text, names });
export const told = (...lines: (string | ReportLine)[]): Section => ({ kind: 'told', lines: lines.map((line) => (typeof line === 'string' ? lineOf(line) : line)) });
export const none: Section = { kind: 'said-none' };
export const notSaid: Section = { kind: 'not-said' };

export const reportOf = (patch: Partial<Report> = {}): Report => ({ did: told('moved the limit'), decided: none, leftOut: told('history'), notChecked: told('the real page', 'Safari'), whole: 'yes', ...patch });

export const RESTED: WhatCame['how'] = { kind: 'at-rest', stillRuns: 'nothing' };
export const early = (why: Extract<WhatCame['how'], { kind: 'before-its-end' }>['why']): WhatCame['how'] => ({ kind: 'before-its-end', why });

/** An end twelve minutes before `NOW_MS`, with a report, that nobody read. */
export const NOW_MS = Date.parse('2026-12-26T10:12:00.000Z');
export const endOf = (patch: Partial<WhatCame> = {}, report: ReportAsked = 'yes', checks: ChecksSeen | null = null): TaskEnd => ({
  task: 'task',
  report,
  checks,
  came: { id: 'end-1', at: '2026-12-26T10:00:00.000Z', how: RESTED, told: { kind: 'report', report: reportOf() }, settled: 'not', since: 'nothing', lastEnded: null, ...patch },
});

/** A run that began `minutes` before `NOW_MS` and took ten seconds. */
export const runOf = (kind: CheckRun['kind'], outcome: CheckRun['outcome'], minutes: number, command = 'pnpm test -- cart'): CheckRun => {
  const at = NOW_MS - minutes * 60_000;
  return { kind, command, outcome, editsFirst: false, beganAt: new Date(at).toISOString(), endedAt: new Date(at + 10_000).toISOString() };
};
export const seenOf = (runs: CheckRun[], patch: Partial<ChecksSeen> = {}): ChecksSeen => ({ runs, commands: 14, heard: 'all', tookAwayAt: null, editedAt: null, ...patch });
