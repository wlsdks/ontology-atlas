import { useWaitsStage } from '@/features/work-run';
import { useShownTurn, type AnswerTurn } from '@/widgets/agent-talk-panel';

import { asksQuestion } from './for-you-row';

const ASK = 'ask:';

/** Keeps the run card off this page while the open item already shows that run, or the request it waits on. */
export function useShownWork(selectedKey: string | null, turns: ReadonlyMap<string, AnswerTurn>): void {
  useShownTurn([...turns.values()].find((turn) => asksQuestion(selectedKey, turn)) ?? null);
  useWaitsStage(selectedKey?.startsWith(ASK) ? [selectedKey.slice(ASK.length)] : []);
}
