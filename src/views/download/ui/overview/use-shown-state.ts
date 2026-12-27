import { useEffect, useState, type RefObject } from 'react';

import { whenIdle } from '@/shared/lib/scheduling/when-idle';

import type { AnswerState, ListedTask } from '../../model/work-pieces';

/** What the example stands at: the visitor's answer, and the task being read. */
export interface ExampleState {
  answer: AnswerState;
  reading: ListedTask;
}

/** Marks a picture with the state it belongs to, so the state is shown only once its pictures are here. */
export const listKey = ({ answer, reading }: ExampleState) => `list-${answer}-${reading}`;
export const answerKey = (answer: AnswerState) => `answer-${answer}`;

/**
 * The state to draw. It follows `wanted` once every picture of it has arrived, and until then stays
 * as it is, so neither the list nor the question is ever an empty box. A picture that fails counts as
 * arrived: its words stand in for it.
 */
export function useShownState(bench: RefObject<HTMLElement | null>, wanted: ExampleState): ExampleState {
  const [shown, setShown] = useState(wanted);
  const { answer, reading } = wanted;

  useEffect(() => {
    const awaited = [listKey({ answer, reading }), answerKey(answer)].flatMap((key) => [
      ...(bench.current?.querySelectorAll<HTMLImageElement>(`[data-state="${key}"] img, img[data-state="${key}"]`) ?? []),
    ]);
    // An unseen picture may still wait for its turn; it is needed now.
    for (const picture of awaited) picture.loading = 'eager';
    const settle = () => {
      if (awaited.every((picture) => picture.complete)) setShown({ answer, reading });
    };
    settle();
    for (const picture of awaited) {
      picture.addEventListener('load', settle);
      picture.addEventListener('error', settle);
    }
    return () => {
      for (const picture of awaited) {
        picture.removeEventListener('load', settle);
        picture.removeEventListener('error', settle);
      }
    };
  }, [bench, answer, reading]);

  return shown;
}

/** False while the page loads, so the first load carries one list picture; then the others are fetched. */
export function usePageIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let cancel = () => {};
    const wait = () => {
      cancel = whenIdle(() => setIdle(true));
    };
    if (document.readyState === 'complete') wait();
    else window.addEventListener('load', wait, { once: true });
    return () => {
      window.removeEventListener('load', wait);
      cancel();
    };
  }, []);
  return idle;
}
