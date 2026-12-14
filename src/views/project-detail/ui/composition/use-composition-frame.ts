import { useLayoutEffect, useState, type RefObject } from "react";
import { TEXT_SIZE_ROOT_PERCENT, useTextSize } from "@/shared/lib/preferences/text-size";

/** The map fills the window below its top edge, down to this breath; never shorter than the floor. */
const BOTTOM_BREATH_PX = 40;
const MIN_HEIGHT_PX = 340;
/** jsdom and a frame not yet measured lay out at this size; a browser measures before the first paint. */
const UNMEASURED = { width: 960, height: 600 } as const;

function scrollingAncestorOf(node: HTMLElement): HTMLElement | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === "auto" || overflow === "scroll") return parent;
  }
  return null;
}

/** How much CSS `zoom` above `node` enlarges it on screen (1.1 on a 2400px window); 1 when unzoomed. */
function screenScaleOf(node: HTMLElement, screenWidth: number): number {
  return node.offsetWidth > 0 ? screenWidth / node.offsetWidth : 1;
}

/** Screen pixels between the window's bottom and the frame's top with its scroller at the top. */
function screenRoomBelow(node: HTMLElement, frameTop: number): number {
  const scroller = scrollingAncestorOf(node);
  if (!scroller) return window.innerHeight - (frameTop + window.scrollY);
  const scrollerBox = scroller.getBoundingClientRect();
  const scrolledBy = scroller.scrollTop * screenScaleOf(scroller, scrollerBox.width);
  return window.innerHeight - (frameTop + scrolledBy);
}

/**
 * The composition map's box in the frame's own CSS pixels (a zoomed page draws them larger): the
 * frame's width, and the window's height below the frame's top in the page. Re-measured on resize
 * at most once per frame, never animated.
 */
export function useCompositionFrame(frameRef: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [frame, setFrame] = useState<{ width: number; height: number }>(UNMEASURED);
  useLayoutEffect(() => {
    const node = frameRef.current;
    if (!node) return;
    let pending = 0;
    let lastTop = Number.NaN;
    const measure = () => {
      pending = 0;
      const box = node.getBoundingClientRect();
      if (node.offsetWidth === 0) return;
      const scale = screenScaleOf(node, box.width);
      const room = screenRoomBelow(node, box.top) / scale - BOTTOM_BREATH_PX;
      const next = { width: node.offsetWidth, height: Math.max(MIN_HEIGHT_PX, Math.round(room)) };
      setFrame((previous) => (previous.width === next.width && previous.height === next.height ? previous : next));
      // The page rises in on a transform no observer reports: measure each frame until the top holds still.
      if (box.top !== lastTop) schedule();
      lastTop = box.top;
    };
    const schedule = () => {
      if (pending === 0) pending = window.requestAnimationFrame(measure);
    };
    measure();
    // Ancestors too: a header that grows after the web font loads moves the frame down without
    // resizing it, and only the ancestors' heights change.
    const observer = new ResizeObserver(schedule);
    const scroller = scrollingAncestorOf(node);
    for (let target: HTMLElement | null = node; target && target !== scroller && target !== document.body; target = target.parentElement) {
      observer.observe(target);
    }
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (pending !== 0) window.cancelAnimationFrame(pending);
    };
  }, [frameRef]);
  return frame;
}

/** The root font size over 16px, as the reader's text size sets it; the map's spacing scales by it. */
export function useRemScale(): number {
  return TEXT_SIZE_ROOT_PERCENT[useTextSize()] / 100;
}
