import { useCallback, type Ref } from 'react';

import { deadline } from '@/shared/lib/scheduling/delays';

import { readArrivalMemory, writeArrivalMemory } from './route-arrival-memory-store';

/** How long a returning scroller waits for its rows to be tall enough again. */
const RESTORE_WINDOW_MS = 4_000;
/** Input that says the person moves the scroller now, so nothing moves it back under them. */
const PERSON_MOVES = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

/**
 * The router too gives scrollers back their place, by where they stand in the page, and a step within a screen
 * starts from the places before it: another document in the same column would open as far down as the last one.
 * With a name of its own a scroller is taken for no other. Encoded, because the router puts it in a selector.
 */
const ROUTER_NAME = 'data-scroll-restoration-id';

const memoryOf = (key: string) => `scroll:${key}`;

/** Whether a place below the top is kept under `key`: without one, a screen's own place (a marked block) stands. */
export function hasKeptScroll(key: string): boolean {
  return (readArrivalMemory<number>(memoryOf(key)) ?? 0) > 0;
}

/** For a press that names its own place: what is kept under `key` would win over it. */
export function forgetKeptScroll(key: string): void {
  writeArrivalMemory(memoryOf(key), 0);
}

/**
 * A ref for a scroller that stands where the person left it when they come back to its screen, by
 * Back or by the rail alike. The place is kept in memory for the app's run under `key`, which names the
 * folder and what the scroller shows, so another folder or document starts at its own place. A screen
 * that reads its rows again after it mounts is shorter at first: the place is set as soon as the rows
 * reach it, and never once the person has moved. `null` keeps nothing. `also` is the screen's own ref for
 * the same element; it must be stable. `landsElsewhere` says this arrival already names its own place (a
 * section, a search match), so the kept one stays out of its way; it must be stable too.
 */
export function useKeptScroll<T extends HTMLElement = HTMLDivElement>(
  key: string | null,
  also?: Ref<T>,
  landsElsewhere?: () => boolean,
): (node: T | null) => () => void {
  return useCallback((node: T | null) => {
    const release = setRef(also, node);
    if (!node || key === null) return release;
    const memory = memoryOf(key);
    node.setAttribute(ROUTER_NAME, encodeURIComponent(key));
    let settle: (() => void) | null = null;

    const restore = () => {
      settle?.();
      const wanted = readArrivalMemory<number>(memory) ?? 0;
      if (wanted === 0) {
        // One scroller shared by several screens still holds the last one's place.
        if (node.scrollTop > 0) node.scrollTop = 0;
        return;
      }
      const rows = new MutationObserver(() => place());
      const settled = () => {
        settle = null;
        rows.disconnect();
        cancelWindow();
        for (const type of PERSON_MOVES) node.removeEventListener(type, taken);
      };
      const taken = () => {
        settled();
        keep();
      };
      const cancelWindow = deadline(settled, RESTORE_WINDOW_MS);
      const place = () => {
        const furthest = node.scrollHeight - node.clientHeight;
        if (furthest <= 0) return;
        node.scrollTop = Math.min(wanted, furthest);
        if (furthest >= wanted) settled();
      };
      settle = settled;
      for (const type of PERSON_MOVES) node.addEventListener(type, taken, { passive: true });
      rows.observe(node, { childList: true, subtree: true });
      place();
    };
    const keep = () => {
      if (settle === null && node.clientHeight > 0) writeArrivalMemory(memory, node.scrollTop);
    };

    /* A hidden tab panel has no height and loses its place, so it is set again when the panel shows. */
    let shown = node.clientHeight > 0;
    const size = new ResizeObserver(() => {
      const shows = node.clientHeight > 0;
      if (shows && !shown) restore();
      shown = shows;
    });
    size.observe(node);
    if (!landsElsewhere?.()) restore();
    node.addEventListener('scroll', keep, { passive: true });
    return () => {
      settle?.();
      size.disconnect();
      node.removeEventListener('scroll', keep);
      node.removeAttribute(ROUTER_NAME);
      release();
    };
  }, [key, also, landsElsewhere]);
}

function setRef<T>(ref: Ref<T> | undefined, node: T | null): () => void {
  if (!ref) return () => undefined;
  if (typeof ref === 'function') {
    const cleanup = ref(node);
    return typeof cleanup === 'function' ? cleanup : () => void ref(null);
  }
  ref.current = node;
  return () => {
    ref.current = null;
  };
}
