import type { AskedOption, TaskAsk } from '@/shared/contract/task-asks';

/** What a ticket shows of its agent's first request: a question it can answer here, or a request that only Work answers whole. */
export type Question = { ask: string; kind: 'choice'; text: string; options: readonly AskedOption[] } | { ask: string; kind: 'in-work'; text: string | null; wants: Exclude<TaskAsk['what']['kind'], 'choice'> | 'choice' };

export function questionOf(asks: readonly TaskAsk[], task: string | null): Question | null {
  const first = task === null ? undefined : asks.find((ask) => ask.task === task);
  if (!first) return null;
  const { id: ask, what } = first;
  if (what.kind !== 'choice') return { ask, kind: 'in-work', wants: what.kind, text: null };
  const [only, ...others] = what.questions;
  if (!only) return null;
  return others.length === 0 && !only.takesSeveral ? { ask, kind: 'choice', text: only.text, options: only.options } : { ask, kind: 'in-work', wants: 'choice', text: only.text };
}
