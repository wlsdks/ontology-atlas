import { useTurnStage, useWaitsStage, useWorkRunSnapshot } from '@/features/work-run';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { asksQuestion } from './for-you-row';

/**
 * The conversation whose run card the open item stands in for: its own answer's, while no later run
 * of that conversation needs the card, since a stage hides every card of its conversation. O(runs).
 */
export function shownRunOwner({ runs }: Pick<ReturnType<typeof useWorkRunSnapshot>, 'runs'>, shown: AnswerTurn | null): string | null {
  if (shown === null) return null;
  const turns = [...runs.values()].flatMap((entry) => (entry.kind === 'turn' ? [entry.run] : []));
  const own = turns.find((run) => run.door === 'answer' && run.startedAt === shown.startedAt);
  return own && !turns.some((run) => run.owner === own.owner && run.startedAt > own.startedAt) ? own.owner : null;
}

const ASK = 'ask:';

/** Keeps the run card off this page while the open item already shows that run, or the request it waits on. */
export function useShownWork(selectedKey: string | null, turns: ReadonlyMap<string, AnswerTurn>): void {
  const shown = [...turns.values()].find((turn) => asksQuestion(selectedKey, turn)) ?? null;
  const owner = shownRunOwner(useWorkRunSnapshot(), shown);
  useTurnStage(owner ?? '', owner !== null);
  useWaitsStage(selectedKey?.startsWith(ASK) ? [selectedKey.slice(ASK.length)] : []);
}
