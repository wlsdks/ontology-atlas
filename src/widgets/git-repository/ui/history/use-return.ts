import { useEffect, useEffectEvent, useLayoutEffect, type RefObject } from "react";

/** Where the history is shown again, once a search is over or by a step back to a commit. */
export interface SearchReturn {
  /** The commit opened from the search. */
  hash: string | null;
  /** The merge that brought it, which stands for it where it is not opened. */
  merge: string | null;
  /** Where the history stood before. */
  scrollTop: number;
  /** `auto` leaves a row where it is in view. */
  align: "center" | "auto";
}

/**
 * Goes back to a commit, again with every new state of `rows` until `goBack` says that it is there. A gesture of the
 * person ends it.
 */
export function useReturn({ to, rows, failed, scrollRef, goBack, onReturned }: {
  /** `null` while there is nowhere to go back to. */
  to: SearchReturn | null;
  /** What can bring the commit's row. */
  rows: unknown;
  /** The merge that could not be read, where going on would ask for it again. */
  failed: string | null;
  scrollRef: RefObject<HTMLElement | null>;
  goBack: (to: SearchReturn) => boolean;
  onReturned: () => void;
}): void {
  const step = useEffectEvent((wanted: SearchReturn) => {
    if (goBack(wanted)) onReturned();
  });
  useLayoutEffect(() => {
    if (to) step(to);
  }, [to, rows, failed]);
  const stop = useEffectEvent(onReturned);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!to || !scroller) return;
    const taken = () => stop();
    const acts = ["wheel", "pointerdown", "keydown"] as const;
    for (const act of acts) scroller.addEventListener(act, taken, { passive: true });
    return () => {
      for (const act of acts) scroller.removeEventListener(act, taken);
    };
  }, [to, scrollRef]);
}
