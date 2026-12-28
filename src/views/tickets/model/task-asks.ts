import type { AskedOption, TaskAsk, TaskAsksItem, TaskAsksSnapshot } from '@/shared/contract/task-asks';

/** The requests that stand after what the stream told. O(requests). */
export function asksAfter(asks: readonly TaskAsk[], told: TaskAsksSnapshot | TaskAsksItem): readonly TaskAsk[] {
  if (!('kind' in told)) return told.asks;
  if (told.kind === 'came') return [...asks.filter(({ id }) => id !== told.ask.id), told.ask];
  if (told.kind === 'went') return asks.filter(({ id }) => id !== told.id);
  return told.kind === 'left' ? asks.filter(({ terminal }) => terminal !== told.terminal) : asks;
}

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
