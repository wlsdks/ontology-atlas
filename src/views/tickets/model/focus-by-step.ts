import type { RouterHistory } from '@tanstack/react-router';

import { focusWhenDrawn } from '@/shared/lib/focus-intent/focus-when-drawn';
import { focusWithoutTooltip } from '@/shared/lib/focus-intent/focus-without-tooltip';

type Find = () => HTMLElement | null;

interface Steps {
  /** Where focus belongs on a step of the history, by the step's key. A step that is replaced gets another key. */
  places: Map<string, Find>;
  stopWaiting: () => void;
}

const stepsOf = new WeakMap<RouterHistory, Steps>();

/** The name of an opened ticket, or what stands in its place where it cannot be shown. */
export const nameOfOpened = (number: string): Find => () => {
  const name = document.querySelector<HTMLElement>(
    `[data-testid="ticket-open"][data-ticket="${number}"] h2, :has(+ [data-testid="ticket-unreadable"]) h2, [data-testid="ticket-not-shown"]`,
  );
  if (!name) return null;
  name.tabIndex = -1;
  name.classList.add('outline-none');
  return name;
};

/** The press on `number` among the tickets linked with `opened`. */
export const pressOnLinked = (opened: string, number: string): Find => () =>
  document.querySelector(`[data-testid="ticket-open"][data-ticket="${opened}"] [data-linked="${number}"] button`);

function land(find: Find): boolean {
  const place = find();
  if (!place) return false;
  const held = document.activeElement;
  // Focus on something smaller than the page is where the person put it.
  if (held && !held.contains(place)) return true;
  focusWithoutTooltip(place, { preventScroll: true });
  // A ticket opens at its top, so its name is in view; a row to come back to may stand far below.
  place.closest('[data-linked]')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  return document.activeElement === place;
}

/** Focus goes to `find` on the step on show each time Back or Forward comes to it, and now where `when` says so. */
export function focusOnThisStep(history: RouterHistory, find: Find, when: 'now-and-on-return' | 'on-return'): void {
  let steps = stepsOf.get(history);
  if (!steps) {
    const made: Steps = { places: new Map(), stopWaiting: () => undefined };
    history.subscribe(({ location }) => {
      made.stopWaiting();
      const place = made.places.get(location.state.__TSR_key ?? '');
      made.stopWaiting = place ? focusWhenDrawn(document.body, () => land(place)) : () => undefined;
    });
    stepsOf.set(history, made);
    steps = made;
  }
  const { __TSR_key: step } = history.location.state;
  if (step) steps.places.set(step, find);
  if (when === 'on-return') return;
  steps.stopWaiting();
  steps.stopWaiting = focusWhenDrawn(document.body, () => land(find));
}
