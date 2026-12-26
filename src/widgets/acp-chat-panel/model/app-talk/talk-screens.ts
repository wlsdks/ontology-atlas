import type { TalkDoors, TalkOffer, TalkRuntimes } from './talk-types';

/** One moment of the talk: what a screen offers, with the doors and agents that screen was drawn from. */
export interface TalkView {
  offer: TalkOffer;
  doors: TalkDoors;
  runtimes: TalkRuntimes;
}

export interface TalkScreens {
  subscribe: (listener: () => void) => () => void;
  /** As the screen on show was last drawn, or the last one was. */
  read: () => TalkView | null;
  isOnShow: () => boolean;
  /** Counts the arrivals of screens with a talk. */
  visits: () => number;
  show: (view: TalkView) => void;
  leave: () => void;
  /** Another folder is open: what a screen left of the one before would keep it alive. */
  opened: (folder: string | null) => void;
}

function hasSameValues<Values extends object>(one: Values, other: Values): boolean {
  const keys = Object.keys(other) as (keyof Values)[];
  return keys.length === Object.keys(one).length && keys.every((key) => one[key] === other[key]);
}

const isSame = (one: TalkView, other: TalkView) => hasSameValues(one.offer, other.offer)
  && hasSameValues(one.doors, other.doors) && hasSameValues(one.runtimes, other.runtimes);

/**
 * The seam between the app's one talk and the screen it stands beside. A screen that goes leaves its
 * last view, which the talk goes on drawing from out of sight until a screen offers again.
 */
export function createTalkScreens(): TalkScreens {
  const listeners = new Set<() => void>();
  let view: TalkView | null = null;
  let onShow = false;
  let visits = 0;
  const announce = () => listeners.forEach((listener) => listener());
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => view,
    isOnShow: () => onShow,
    visits: () => visits,
    show(next) {
      if (onShow && view && isSame(view, next)) return;
      if (!onShow) visits += 1;
      view = next;
      onShow = true;
      announce();
    },
    leave() {
      onShow = false;
      announce();
    },
    opened(folder) {
      if (onShow || !view || view.offer.folder === folder) return;
      view = null;
      announce();
    },
  };
}
