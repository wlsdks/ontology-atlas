import type { PanelPress, TalkDoors, TalkOffer, TalkRuntimes, TalkTold } from './talk-types';

/** One moment of the talk: what a screen offers, with the doors and agents that screen was drawn from. */
export interface TalkView {
  offer: TalkOffer;
  doors: TalkDoors;
  runtimes: TalkRuntimes;
}

const NOTHING_TOLD: TalkTold = {
  facts: { waiting: false, failedUnread: false, doneUnread: false, working: null },
  own: { isAtWork: false, agent: null, lastEndMs: null },
  wasMoruSentOff: false,
};

export interface TalkScreens {
  subscribe: (listener: () => void) => () => void;
  /** As the screen on show was last drawn, or the last one was. */
  read: () => TalkView | null;
  isOnShow: () => boolean;
  /** Counts the arrivals of screens with a talk. */
  visits: () => number;
  /** The offer's `entries` as its screen, or another folder in it, came: a press since then may be older than the panel. */
  entriesOnArrival: () => number;
  show: (view: TalkView) => void;
  leave: () => void;
  /** Whether the panel was open already as this screen came, so that it does not move in. */
  wasOpenOnArrival: () => boolean;
  /** Opens or hides the panel, and keeps what kind of press it was for the movement. */
  press: (press: PanelPress) => void;
  /** The panel stands open as the screen comes, though the screen learned of its folder only now. */
  standOpen: () => void;
  takePress: () => PanelPress;
  /** Whether the talk's panel is drawn, on show or behind a screen; it looks after what is still to be sent. */
  isSeated: () => boolean;
  /** Told by the seat as it is drawn; the returned function, as it goes. */
  seat: () => () => void;
  /** Whether the talk's own piece of code has come, without which neither its panel nor Moru can be drawn. */
  isPieceHere: () => boolean;
  pieceCame: () => void;
  /** What the talk tells of itself, which is nothing until its own piece of code has come. */
  told: () => TalkTold;
  tell: (told: TalkTold) => void;
  /** Another folder is open: what a screen left of the one before would keep it alive. */
  opened: (folder: string | null) => void;
}

export function hasSameValues<Values extends object>(one: Values, other: Values): boolean {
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
  let openOnArrival = false;
  let entriesOnArrival = 0;
  let pressed: PanelPress = 'cuts';
  let told = NOTHING_TOLD;
  let seats = 0;
  let isPieceHere = false;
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
    entriesOnArrival: () => entriesOnArrival,
    show(next) {
      if (onShow && view && isSame(view, next)) return;
      if (!onShow || view?.offer.folder !== next.offer.folder) entriesOnArrival = next.offer.entries;
      if (!onShow) {
        visits += 1;
        openOnArrival = next.offer.isPanelOpen;
      }
      view = next;
      onShow = true;
      announce();
    },
    leave() {
      onShow = false;
      announce();
    },
    wasOpenOnArrival: () => openOnArrival,
    press(press) {
      if (!onShow) return;
      pressed = press;
      view?.offer.toggle();
    },
    standOpen() {
      pressed = 'stands';
    },
    takePress() {
      const press = pressed;
      pressed = 'cuts';
      return press;
    },
    isSeated: () => seats > 0,
    seat() {
      seats += 1;
      return () => {
        seats -= 1;
      };
    },
    isPieceHere: () => isPieceHere,
    pieceCame() {
      if (isPieceHere) return;
      isPieceHere = true;
      announce();
    },
    told: () => told,
    tell(next) {
      if (told.wasMoruSentOff === next.wasMoruSentOff && hasSameValues(told.facts, next.facts) && hasSameValues(told.own, next.own)) return;
      told = next;
      announce();
    },
    opened(folder) {
      if (onShow || !view || view.offer.folder === folder) return;
      view = null;
      announce();
    },
  };
}
