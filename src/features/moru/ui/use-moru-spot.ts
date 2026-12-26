import { useLayoutEffect, useState } from 'react';

import { readMapLineTop, readRailRoom } from '../lib/first-place';
import { readPageControls } from '../lib/page-controls';
import { useWindowSize } from '../lib/use-window-size';
import type { MoruSize, Point } from '../model/body';
import { nearestClearSpot } from '../model/clear-spot';
import { firstPlace, placeInWindow } from '../model/kept-place';
import { useKeptPlace } from '../model/moru-preferences';

/** Marks what is his own, so he is never moved off himself. */
export const HIS_OWN = 'data-moru-own';

export interface MoruSpot {
  feet: Point;
  /** He stands on the rail where nobody put him, and carries the word for the talk. */
  onRail: boolean;
  isFirst: boolean;
}

/**
 * Where he is drawn on this screen. Read again when he is dropped, his size or the window changes, or
 * `arrival` does (a screen that has just been drawn); never while the page scrolls or a panel opens.
 */
export function useMoruSpot(size: MoruSize, arrival: string): MoruSpot | null {
  const kept = useKeptPlace();
  const window = useWindowSize();
  const [spot, setSpot] = useState<MoruSpot | null>(null);
  useLayoutEffect(() => {
    if (window.width === 0) return;
    if (kept === null) {
      const first = firstPlace(size, window, readRailRoom(), readMapLineTop());
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the place depends on where the page's own controls were laid out, known only after the commit
      setSpot({ ...first, isFirst: true });
      return;
    }
    const controls = readPageControls(window, (element) => element.closest(`[${HIS_OWN}]`) !== null);
    setSpot({ feet: nearestClearSpot(placeInWindow(kept, size, window), size, window, controls), onRail: false, isFirst: false });
  }, [kept, size, window, arrival]);
  return spot;
}
