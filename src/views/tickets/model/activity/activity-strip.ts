import { TRAIL_WINDOW_MS } from '@/shared/lib/work-status/signals/step-trail';

import type { StepOfTicket } from '../steps-of-ticket';
import { checkKindOf, endedMs } from './check-outcome';

export const LANES = ['read', 'edit', 'check', 'command'] as const;
export type Lane = (typeof LANES)[number];

const READS: ReadonlySet<string> = new Set(['Read', 'Grep', 'Glob', 'LS', 'NotebookRead', 'WebFetch', 'WebSearch']);
const EDITS: ReadonlySet<string> = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

export function laneOf(of: StepOfTicket): Lane {
  if (READS.has(of.step.tool)) return 'read';
  if (EDITS.has(of.step.tool)) return 'edit';
  return checkKindOf(of) ? 'check' : 'command';
}

/** Where the axis ends: the page's clock, or the newest step that came since it last moved. */
export const axisEndMs = (steps: readonly StepOfTicket[], clockMs: number): number => steps.reduce((end, { step }) => Math.max(end, step.startedAtMs, step.endedAtMs ?? 0), clockMs);

/** Where a step lies on the axis, as parts of its length; a step that runs reaches its end. */
export function spanOf(of: StepOfTicket, endMs: number): { from: number; length: number } {
  const beginMs = endMs - TRAIL_WINDOW_MS;
  const from = Math.max(0, (of.step.startedAtMs - beginMs) / TRAIL_WINDOW_MS);
  const to = Math.min(1, ((endedMs(of) ?? endMs) - beginMs) / TRAIL_WINDOW_MS);
  return { from, length: Math.max(0, to - from) };
}

/** The steps the axis has room for. */
export const stepsOnAxis = (steps: readonly StepOfTicket[], endMs: number): StepOfTicket[] => steps.filter((of) => (endedMs(of) ?? endMs) >= endMs - TRAIL_WINDOW_MS);
