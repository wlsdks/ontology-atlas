import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { RecheckRow } from './recheck';
import type { RecheckBoard } from './use-recheck-board';
import { useCitedCounts } from './use-cited-code';
import { isAnswered, openingQuestion, questionAfter, reviewHeaps, type AgentReadings, type CitedByDocument, type Heap, type Question } from './review-queue';

export interface ReviewQueue {
  heaps: readonly Heap[];
  /** Every question, heap after heap, as the list shows them. */
  listed: readonly Question[];
  heap: Heap | null;
  /** The question on screen; `null` when none is left. */
  question: Question | null;
  /** Its place in `listed`, from 0. */
  at: number;
  cited: CitedByDocument;
  /** A question may be drawn: the order it was taken from is known, or it was on screen before. */
  isReady: boolean;
  choose: (key: string) => void;
  /** The question `step` places on in the list, round its end; `null` when it is the only one. */
  beside: (step: 1 | -1) => Question | null;
}

const questionsOf = (heaps: readonly Heap[]) => heaps.flatMap((heap) => heap.questions);

/**
 * Which question of the list stands on the screen; once it is answered, the one that followed it. A
 * visit takes its first one only when `isListRead`: the rows, what changed behind each and what the
 * last check found new are all known, and so is the group each row sorts into. The one taken stays.
 */
export function useReviewQueue(board: RecheckBoard, isListRead: boolean, readings: AgentReadings): ReviewQueue {
  const { triage } = board;
  const rows = useMemo<RecheckRow[]>(() => [triage.first, triage.tidy].flatMap(({ groups }) => groups.flatMap((group) => group.rows)), [triage]);
  const { cited, isRead } = useCitedCounts(rows);
  const heaps = useMemo(() => reviewHeaps(triage, cited, readings), [triage, cited, readings]);
  const [chosen, setChosen] = useArrivalMemory<string | null>(`${useVaultSessionIdentityScope()}:recheck-chosen`, null);
  const [stood, setStood] = useState<{ heaps: readonly Heap[]; key: string | null }>({ heaps, key: null });
  const listed = useMemo(() => questionsOf(heaps), [heaps]);
  const kept = listed.find(({ key }) => key === chosen);
  const isLeft = stood.key !== null && isAnswered(stood.key, questionsOf(stood.heaps), listed);
  const next = isLeft && (kept === undefined || kept.key === stood.key) ? questionAfter(stood.key!, stood.heaps, heaps) : undefined;
  // A chosen one that is not listed is on its way back from an undo: the one on screen stays until it is here.
  const question = next ?? kept ?? listed.find(({ key }) => key === stood.key) ?? (isRead && isListRead ? openingQuestion(listed) : undefined) ?? null;
  const nextKey = next?.key;
  useLayoutEffect(() => {
    if (nextKey !== undefined) setChosen(nextKey);
  }, [nextKey, setChosen]);
  // Until the next question is the chosen one, the heaps as they stood say which it is.
  if (nextKey === undefined && (stood.heaps !== heaps || stood.key !== (question?.key ?? null))) setStood({ heaps, key: question?.key ?? null });
  const heap = heaps.find(({ questions }) => questions.some(({ key }) => key === question?.key)) ?? null;
  const at = Math.max(0, listed.findIndex(({ key }) => key === question?.key));
  const beside = useCallback((step: 1 | -1) => (listed.length > 1 ? listed.at((at + step) % listed.length)! : null), [at, listed]);
  return { heaps, listed, heap, question, at, cited, isReady: isRead && (question !== null || isListRead), choose: setChosen, beside };
}
