import { useCallback, useSyncExternalStore } from 'react';

import { keptPanels } from '../kept-panels';
import { createAnswerTurns, type AnswerTurn } from './answer-turns';
import { questionAnswer } from './question-answer';

/** The app session's answers, one state for Needs you and Unverified; memory only. */
export const answerTurns = createAnswerTurns(questionAnswer, keptPanels);

/** The turn that carries, or carried, this question's answer; `answerTurnKey` names it. */
export function useAnswerTurn(key: string): AnswerTurn | null {
  const read = useCallback(() => answerTurns.read().get(key) ?? null, [key]);
  return useSyncExternalStore(answerTurns.subscribe, read, () => null);
}
