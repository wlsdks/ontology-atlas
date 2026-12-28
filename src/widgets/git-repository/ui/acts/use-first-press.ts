import { useEffect, type RefObject } from "react";

/** The attribute of the row of presses at a question's foot. */
export const QUESTION_ACTS = { "data-question-acts": "" };

/**
 * Gives the keyboard to the chosen answer, or else to the first press at the question's foot, never to a file it
 * names. `asked` changes with each question; one that takes the place of another takes the keyboard that the
 * other's press left behind, and none that the person has moved on.
 */
export function useFirstPress(boxRef: RefObject<HTMLElement | null>, asked: unknown): void {
  useEffect(() => {
    const box = boxRef.current;
    if (!box || (document.activeElement !== null && !document.activeElement.contains(box))) return;
    box.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], [data-question-acts] button')?.focus({ preventScroll: true });
  }, [boxRef, asked]);
}
