import { useTurnStage, useWorkRunSnapshot } from '@/features/work-run';

import type { AnswerTurn } from './answer-turns';

/**
 * The conversation whose run card the page stands in for: its own answer's, while no later run
 * of that conversation needs the card, since a stage hides every card of its conversation. O(runs).
 */
export function shownRunOwner({ runs }: Pick<ReturnType<typeof useWorkRunSnapshot>, 'runs'>, shown: AnswerTurn | null): string | null {
  if (shown === null) return null;
  const turns = [...runs.values()].flatMap((entry) => (entry.kind === 'turn' ? [entry.run] : []));
  const own = turns.find((run) => run.door === 'answer' && run.startedAt === shown.startedAt);
  return own && !turns.some((run) => run.owner === own.owner && run.startedAt > own.startedAt) ? own.owner : null;
}

/** Keeps the run card off a page that shows `shown` itself. */
export function useShownTurn(shown: AnswerTurn | null): void {
  const owner = shownRunOwner(useWorkRunSnapshot(), shown);
  useTurnStage(owner ?? '', owner !== null);
}
