const PANE_SELECTOR = '[data-app-shell-pane]';

export interface KeptScreen {
  /** Lays the elements the last commit took out of the pane over it, where they stood. Whether there were any. */
  layInto: (host: HTMLElement) => boolean;
  letGo: () => void;
}

/** The scrolled parts of `pane`, itself included: an element taken out of the page forgets how far it was scrolled. */
function scrolledIn(pane: HTMLElement): { part: Element; left: number; top: number }[] {
  return [pane, ...pane.querySelectorAll('*')].flatMap((part) => (part.scrollTop !== 0 || part.scrollLeft !== 0 ? [{ part, left: part.scrollLeft, top: part.scrollTop }] : []));
}

/** The ground of `element` without what it holds, for what is only looked at. */
function groundOf(element: HTMLElement): HTMLElement {
  const ground = element.cloneNode(false) as HTMLElement;
  for (const name of ['id', 'data-testid', 'data-app-shell-pane', 'data-app-shell-pane-frame', 'aria-busy']) ground.removeAttribute(name);
  return ground;
}

/**
 * Keeps the screen on show for a next one that needs time to draw after it took the pane. It is held as the very
 * elements React lets go of, so nothing is drawn twice and no picture of the page is made.
 */
export function keepScreen(): KeptScreen | null {
  const pane = document.querySelector<HTMLElement>(PANE_SELECTOR);
  const frame = pane?.parentElement;
  if (!pane || !frame) return null;
  const { left, top, width, height } = frame.getBoundingClientRect();
  const scrolled = scrolledIn(pane);
  // Taken at the press: the pane's own classes are the map's once the map is in it.
  const ground = groundOf(frame);
  const slot = groundOf(pane);
  const changes = new MutationObserver(() => {});
  changes.observe(pane, { childList: true });
  return {
    layInto: (host) => {
      const taken = changes.takeRecords().flatMap(({ removedNodes }) => [...removedNodes]).filter((node) => !node.isConnected);
      changes.disconnect();
      if (taken.length === 0) return false;
      Object.assign(ground.style, { position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, margin: '0' });
      slot.append(...taken);
      // The next screen has the same names, and a look-up by one must find it. A drawing refers to its own parts by theirs.
      for (const named of slot.querySelectorAll('[id]')) if (named instanceof HTMLElement) named.removeAttribute('id');
      for (const named of slot.querySelectorAll('[data-testid]')) named.removeAttribute('data-testid');
      ground.append(slot);
      host.replaceChildren(ground);
      // Put back into the page, each entrance would begin anew from nothing.
      for (const entrance of ground.getAnimations({ subtree: true })) if (Number.isFinite(entrance.effect?.getComputedTiming().endTime)) entrance.finish();
      for (const { part, left: scrollLeft, top: scrollTop } of scrolled) (part === pane ? slot : part).scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' });
      return true;
    },
    letGo: () => changes.disconnect(),
  };
}
