import { useEffect, useRef } from "react";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import type { LibrarySelection } from "../library-selection";

/**
 * Focus on the saved answer's refresh button once the reader shows that answer. A save names the
 * answer in `pendingAnswerFocus` and opens it; opening anything else first forgets the request.
 */
export function useSavedAnswerFocus(opened: LibrarySelection, shownAnswerSlug: string | null) {
  const answerRefreshButtonRef = useRef<HTMLButtonElement>(null);
  const pendingAnswerFocus = useRef<string | null>(null);
  const intent = useFocusIntent();
  useEffect(() => {
    const target = pendingAnswerFocus.current;
    if (!target) return;
    if (opened?.kind !== "wiki" || opened.slug !== target) {
      pendingAnswerFocus.current = null;
      return;
    }
    if (shownAnswerSlug !== target) return;
    pendingAnswerFocus.current = null;
    intent.focus(answerRefreshButtonRef);
  }, [intent, opened, shownAnswerSlug]);
  return { answerRefreshButtonRef, pendingAnswerFocus };
}
