import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { focusWithoutTooltip } from "@/shared/ui/hints/tooltip";

/** The page's width, beside the rail, from which all three columns stand: that of a 1360 window. */
const COLUMNS_FROM = 1296;

export interface SideFold {
  /** It stands: beside the list, or over it. */
  isShown: boolean;
  /** The page is too narrow for three columns, so it lies over the list and the rest steps back. */
  isOver: boolean;
  /** The page has no room for three columns. */
  isNarrow: boolean;
  /** The press that brings it back is there, in the first line of the list. */
  hasOpener: boolean;
  toggle: () => void;
  /** Takes away one that lies over the list; one beside the list stays. */
  close: () => void;
}

/** Whether Git's sidebar stands, on a page as wide as the element of `pageRef`. A choice made on a wide page is kept while the app runs. */
export function useSideFold(pageRef: RefObject<HTMLElement | null>): { side: SideFold; sideRef: RefObject<HTMLElement | null>; openerRef: RefObject<HTMLButtonElement | null> } {
  const [isNarrow, setNarrow] = useState(false);
  const [isFolded, setFolded] = useArrivalMemory("git-side-folded", false);
  const [isLaidOver, setLaidOver] = useState(false);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const sideRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) return undefined;
    const read = () => {
      if (page.clientWidth > 0) setNarrow(page.clientWidth < COLUMNS_FROM);
    };
    read();
    // Before the frame is painted, or the columns would stand a moment in a page without room for them.
    const observer = new ResizeObserver(() => flushSync(read));
    observer.observe(page);
    return () => observer.disconnect();
  }, [pageRef]);
  if (!isNarrow && isLaidOver) setLaidOver(false);

  const intent = useFocusIntent();
  const isShown = isNarrow ? isLaidOver : !isFolded;
  const show = useCallback(
    (next: boolean) => {
      if (isNarrow) setLaidOver(next);
      else setFolded(!next);
      // The press that was used is gone, or under the sidebar.
      intent.step(() => {
        const to = next ? sideRef.current?.querySelector<HTMLElement>('[data-row-index][tabindex="0"]') : openerRef.current?.offsetParent ? openerRef.current : pageRef.current?.querySelector<HTMLElement>('[data-testid="page-list-button"]');
        // On the narrowest page the opener is away with the list, and the press that brings the list leads on.
        // The opener's hint would lie over the name of what was just chosen.
        focusWithoutTooltip(to, { preventScroll: true });
        return to != null && document.activeElement === to;
      });
    },
    [isNarrow, setFolded, intent, pageRef],
  );
  const toggle = useCallback(() => show(!isShown), [show, isShown]);
  const isOver = isNarrow && isLaidOver;
  const close = useCallback(() => {
    if (isOver) show(false);
  }, [isOver, show]);
  return { side: { isShown, isOver, isNarrow, hasOpener: isNarrow || isFolded, toggle, close }, sideRef, openerRef };
}
