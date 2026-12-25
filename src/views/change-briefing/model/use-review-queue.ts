import { useCallback, useLayoutEffect, useMemo, useState } from 'react';

import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import type { RecheckRow } from './recheck';
import type { RecheckBoard } from './use-recheck-board';
import { useCitedCounts } from './use-cited-code';
import { isAnswered, openingQuestion, questionAfter, reviewHeaps, type CitedByDocument, type Heap, type HeapName, type Question } from './review-queue';

export interface ReviewQueue {
  heaps: readonly Heap[];
  heap: Heap | null;
  /** The question on screen; `null` when none is left. */
  question: Question | null;
  /** Its place in the heap, from 0. */
  at: number;
  cited: CitedByDocument;
  /** A question may be drawn: the order it was taken from is known, or it was on screen before. */
  isReady: boolean;
  choose: (key: string) => void;
  openHeap: (name: HeapName) => void;
  /** The question `step` places on, round the end of the heap. */
  move: (step: 1 | -1) => void;
}

const questionsOf = (heaps: readonly Heap[]) => heaps.flatMap((heap) => heap.questions);

/**
 * Which question of the list stands on the screen; once it is answered, the one that followed it. A
 * visit takes its first one only when `isListRead`: the rows, what changed behind each and what the
 * last check found new are all known, and so is the group each row sorts into. The one taken stays.
 */
export function useReviewQueue(board: RecheckBoard, isListRead: boolean): ReviewQueue {
  const { triage } = board;
  const rows = useMemo<RecheckRow[]>(() => [triage.first, triage.tidy].flatMap(({ groups }) => groups.flatMap((group) => group.rows)), [triage]);
  const { cited, isRead } = useCitedCounts(rows);
  const heaps = useMemo(() => reviewHeaps(triage, cited), [triage, cited]);
  const [chosen, setChosen] = useArrivalMemory<string | null>(`${useVaultSessionIdentityScope()}:recheck-chosen`, null);
  const [stood, setStood] = useState<{ heaps: readonly Heap[]; key: string | null }>({ heaps, key: null });
  const listed = questionsOf(heaps);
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
  const at = heap === null ? 0 : heap.questions.findIndex(({ key }) => key === question?.key);
  const openHeap = useCallback((name: HeapName) => {
    const first = heaps.find((candidate) => candidate.name === name)?.questions[0];
    if (first) setChosen(first.key);
  }, [heaps, setChosen]);
  const move = useCallback((step: 1 | -1) => {
    if (heap) setChosen(heap.questions[(at + step + heap.questions.length) % heap.questions.length]!.key);
  }, [at, heap, setChosen]);
  return { heaps, heap, question, at, cited, isReady: isRead && (question !== null || isListRead), choose: setChosen, openHeap, move };
}
