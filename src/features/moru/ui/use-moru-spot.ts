import { useCallback, useLayoutEffect, useState } from 'react';

import { readMapLineTop, readRailRoom } from '../lib/first-place';
import { readPageControls } from '../lib/page-controls';
import { useWindowSize } from '../lib/use-window-size';
import type { MoruSize, Point, WindowSize } from '../model/body';
import { nearestClearSpot } from '../model/clear-spot';
import { firstPlace, placeInWindow, type KeptPlace } from '../model/kept-place';
import { useKeptPlace } from '../model/moru-preferences';

/** Marks what is his own, so he is never moved off himself. */
export const HIS_OWN = 'data-moru-own';

export interface MoruSpot {
  feet: Point;
  /** He stands on the rail where nobody put him, and carries the word for the talk. */
  onRail: boolean;
}

/**
 * Where he is drawn on this screen. Read again when he is dropped, his size or the window changes, or
 * `arrival` does (a screen that has just been drawn); never while the page scrolls. `readAgain` is for
 * his return: what stood on the screen while the panel was open is no longer where it was.
 */
export function useMoruSpot(size: MoruSize, arrival: string): { spot: MoruSpot | null; readAgain: () => MoruSpot | null } {
  const kept = useKeptPlace();
  const window = useWindowSize();
  const [spot, setSpot] = useState<MoruSpot | null>(null);
  const readAgain = useCallback(() => {
    const read = readSpot(kept, size, window);
    setSpot(read);
    return read;
  }, [kept, size, window]);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the place depends on where the page's own controls were laid out, known only after the commit
    readAgain();
  }, [readAgain, arrival]);
  return { spot, readAgain };
}

function readSpot(kept: KeptPlace | null, size: MoruSize, window: WindowSize): MoruSpot | null {
  if (window.width === 0) return null;
  const place = kept === null ? firstPlace(size, window, readRailRoom(), readMapLineTop()) : { feet: placeInWindow(kept, size, window), onRail: false };
  const feet = nearestClearSpot(place.feet, size, window, readPageControls(window, (element) => element.closest(`[${HIS_OWN}]`) !== null));
  return { feet, onRail: place.onRail && feet.x === place.feet.x && feet.y === place.feet.y };
}
