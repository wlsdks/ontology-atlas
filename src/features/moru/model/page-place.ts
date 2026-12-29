import { useSyncExternalStore } from 'react';

/** Where a page draws Moru itself, and whether the focus was on him when that changed. */
export interface PagePlace {
  /** Moves with the drawing, its top left corner between his feet on the ground; null where no page draws him. */
  door: HTMLElement | null;
  hadFocus: boolean;
}

const NOWHERE: PagePlace = { door: null, hadFocus: false };
let place = NOWHERE;
let timesSeated = 0;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

const put = (door: HTMLElement | null) => {
  const { activeElement } = document;
  // One drawing may give way to the next within a commit, and the button that had the focus is gone between them.
  const isBetween = place.hadFocus && activeElement === document.body;
  place = { door, hadFocus: isBetween || (activeElement?.matches('[data-testid="moru"]') ?? false) };
  tell();
};

/**
 * A page that draws Moru says so here, and he is not drawn a second time in the corner: whoever draws
 * the corner puts his button into `door` instead. While he sits in the talk's panel the page draws none.
 */
export const pagePlace = {
  /** Until the returned function is called. */
  take(door: HTMLElement): () => void {
    put(door);
    return () => {
      if (place.door === door) put(null);
    };
  },
  /** He sits in the panel until the returned function is called. */
  sit(): () => void {
    timesSeated += 1;
    tell();
    return () => {
      timesSeated -= 1;
      tell();
    };
  },
  isSeated: () => timesSeated > 0,
  focusWasGiven() {
    if (place.hadFocus) place = { ...place, hadFocus: false };
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => place,
};

export const useIsSeated = (): boolean => useSyncExternalStore(pagePlace.subscribe, pagePlace.isSeated, () => false);

export const usePagePlace = (): PagePlace => useSyncExternalStore(pagePlace.subscribe, pagePlace.read, () => NOWHERE);
