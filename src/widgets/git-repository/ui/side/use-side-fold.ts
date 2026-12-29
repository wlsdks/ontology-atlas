import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { holdFor } from "@/shared/lib/scheduling/delays";
import { MOTION } from "@/shared/motion/tokens";
import { focusWithoutTooltip } from "@/shared/ui/hints/tooltip";

import { TIMING } from "./use-fold-motion";

/** The page's width, beside the rail, from which all three columns stand: that of a 1360 window. */
const COLUMNS_FROM = 1296;

/** Stands on each part of the page that makes room for the sidebar. */
const GLIDES = "[data-side-glides]";

export interface SideFold {
  /** It stands: beside the list, or over it. */
  isShown: boolean;
  /** It was folded away a moment ago, and the page slides over it. */
  isLeaving: boolean;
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

/**
 * What stands beside the sidebar slides from where it stood when a person folds or opens it, over a sidebar
 * that keeps its place; one that lies over the list slides itself. The page is laid out once, for the end.
 */
function useSideGlide(pageRef: RefObject<HTMLElement | null>, sideRef: RefObject<HTMLElement | null>, isShown: boolean) {
  const isReduced = usePrefersReducedMotion();
  const [isLeaving, setLeaving] = useState(false);
  const stood = useRef<ReadonlyMap<Element, number> | null>(null);
  const running = useRef<readonly Animation[]>([]);
  /** Called by the press, while everything stands where it did. */
  const start = useCallback(() => {
    const page = pageRef.current;
    if (isReduced || !page || typeof page.animate !== "function") return;
    const parts = [...page.querySelectorAll(GLIDES), ...(sideRef.current ? [sideRef.current] : [])];
    stood.current = new Map(parts.map((part) => [part, part.getBoundingClientRect().left]));
    setLeaving(isShown);
  }, [isReduced, pageRef, sideRef, isShown]);
  useLayoutEffect(() => {
    const before = stood.current;
    stood.current = null;
    const page = pageRef.current;
    // Also where the page's width brought it back: the end of a slide away holds it out of the page.
    for (const animation of running.current) animation.cancel();
    running.current = [];
    if (before === null || !page) return;
    const side = sideRef.current;
    const moved: Animation[] = [];
    const slide = (part: Element, from: number, to = 0) => {
      // Over the marks of the sidebar's own fields, which it passes.
      const over = part === side ? {} : { zIndex: 2 };
      if (from !== to) moved.push(part.animate([{ translate: `${from}px 0`, ...over }, { translate: `${to}px 0`, ...over }], { ...TIMING(MOTION.settle), fill: to === 0 ? "none" : "forwards" }));
    };
    for (const part of page.querySelectorAll(GLIDES)) {
      const from = before.get(part);
      if (from !== undefined) slide(part, from - part.getBoundingClientRect().left);
    }
    if (side?.dataset.over !== undefined) {
      const { left, width } = side.getBoundingClientRect();
      const from = (before.get(side) ?? left - width) - left;
      slide(side, from, isShown ? 0 : -width);
    }
    running.current = moved;
  }, [isShown, pageRef, sideRef]);
  useEffect(() => (isLeaving ? holdFor(() => setLeaving(false), MOTION.settle.duration * 1_000) : undefined), [isLeaving]);
  return { isLeaving: isLeaving && !isShown, start };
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
  const { isLeaving, start } = useSideGlide(pageRef, sideRef, isShown);
  const show = useCallback(
    (next: boolean) => {
      start();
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
    [isNarrow, setFolded, intent, pageRef, start],
  );
  const toggle = useCallback(() => show(!isShown), [show, isShown]);
  const isOver = isNarrow && isLaidOver;
  const close = useCallback(() => {
    if (isOver) show(false);
  }, [isOver, show]);
  return { side: { isShown, isLeaving, isOver, isNarrow, hasOpener: isNarrow || isFolded, toggle, close }, sideRef, openerRef };
}
