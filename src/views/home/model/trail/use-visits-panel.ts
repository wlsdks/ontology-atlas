import { useCallback, useState } from "react";

interface Options {
  /** The walk holds more than the place the person stands on. */
  hasVisits: boolean;
  /** Another list stands in the concept index's seat, which holds one at a time. */
  isAnotherListOpen: boolean;
  closeOtherLists: () => void;
  selectedConcept: string | null;
}

export interface VisitsPanelState {
  isOpen: boolean;
  toggle: () => void;
  close: () => void;
}

/**
 * Whether the list of visits stands at the map's left. Opening it closes the list before it; another
 * list that opens, another concept, or a walk that is gone closes it.
 */
export function useVisitsPanel({ hasVisits, isAnotherListOpen, closeOtherLists, selectedConcept }: Options): VisitsPanelState {
  /** The concept that was open when the list opened over it. */
  const [shown, setShown] = useState<{ over: string | null } | null>(null);
  const [anotherSeen, setAnotherSeen] = useState(isAnotherListOpen);
  if (anotherSeen !== isAnotherListOpen) {
    setAnotherSeen(isAnotherListOpen);
    if (isAnotherListOpen) setShown(null);
  }
  if (shown !== null && (!hasVisits || (selectedConcept !== null && selectedConcept !== shown.over))) setShown(null);
  const isOpen = shown !== null;
  const close = useCallback(() => setShown(null), []);
  const toggle = useCallback(() => {
    if (isOpen) {
      close();
      return;
    }
    closeOtherLists();
    setShown({ over: selectedConcept });
  }, [close, closeOtherLists, isOpen, selectedConcept]);
  return { isOpen, toggle, close };
}
