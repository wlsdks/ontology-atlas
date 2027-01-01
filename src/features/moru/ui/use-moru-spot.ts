import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { afterRest, deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';

import { readPageControls } from '../lib/page-controls';
import { useWindowSize } from '../lib/use-window-size';
import type { MoruSize, WindowSize } from '../model/body';
import { placeInCorner, type KeptPlace, type MoruCorner } from '../model/kept-place';
import { useKeptPlace } from '../model/moru-preferences';
import { standingSpot, type MoruSpot } from '../model/standing-spot';

/** Marks what is his own, so he is never moved off himself. */
export const HIS_OWN = 'data-moru-own';

const PAGE = '[data-app-shell-pane]';
/** A screen that reads first draws its controls after its arrival: for this long he looks again once it has been still. */
const SCREEN_DRAWS_MS = 10_000;
const STILL_MS = 150;

/**
 * Where he is drawn on this screen. Read again when he is dropped, his size or the window changes, or
 * `arrival` does (a screen that has just been drawn, and what it draws late), and each time he comes to
 * rest; never while the page scrolls. `readAgain` is for his return: what stood on the screen while the panel was open is no
 * longer where it was, and the rest is not back yet, so a place that was taken before stays taken.
 */
export function useMoruSpot(chosen: MoruSize, corner: MoruCorner, arrival: string, isAtRest: boolean): { spot: MoruSpot | null; readAgain: () => MoruSpot | null } {
  const kept = useKeptPlace(corner.place);
  const window = useWindowSize();
  const [spot, setSpot] = useState<MoruSpot | null>(null);
  const wasTaken = useRef(false);
  const keep = useCallback((read: MoruSpot | null) => {
    setSpot((was) => (was && read && was.size === read.size && was.feet.x === read.feet.x && was.feet.y === read.feet.y ? was : read));
    return read;
  }, []);
  const readAgain = useCallback(
    () => keep(readSpot(wasTaken.current ? null : kept, chosen, corner, window)),
    [keep, kept, chosen, corner, window],
  );
  const readAtRest = useCallback(() => {
    const read = readSpot(kept, chosen, corner, window);
    if (isAtRest) {
      const inCorner = read && placeInCorner(corner, read.size, window);
      wasTaken.current = kept !== null && read !== null && read.feet.x === inCorner?.x && read.feet.y === inCorner?.y;
    }
    keep(read);
  }, [keep, kept, chosen, corner, window, isAtRest]);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the place depends on where the page's own controls were laid out, known only after the commit
    readAtRest();
  }, [readAtRest, arrival]);
  useEffect(() => {
    const page = document.querySelector(PAGE);
    if (!isAtRest || !page) return undefined;
    let cancelRead: CancelDelay = () => {};
    const drawn = new MutationObserver(() => {
      cancelRead();
      cancelRead = afterRest(readAtRest, STILL_MS);
    });
    drawn.observe(page, { childList: true, subtree: true });
    const cancelEnd = deadline(() => drawn.disconnect(), SCREEN_DRAWS_MS);
    return () => {
      drawn.disconnect();
      cancelEnd();
      cancelRead();
    };
  }, [readAtRest, isAtRest, arrival]);
  return { spot, readAgain };
}

function readSpot(kept: KeptPlace | null, chosen: MoruSize, corner: MoruCorner, window: WindowSize): MoruSpot | null {
  if (window.width === 0) return null;
  const controls = readPageControls(window, (element) => element.closest(`[${HIS_OWN}]`) !== null);
  return standingSpot(kept, chosen, { window, corner, controls });
}
