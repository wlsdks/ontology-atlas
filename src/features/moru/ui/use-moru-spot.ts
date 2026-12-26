import { useCallback, useLayoutEffect, useState } from 'react';

import { readMapLineTop, readRailRoom } from '../lib/first-place';
import { readPageControls } from '../lib/page-controls';
import { useWindowSize } from '../lib/use-window-size';
import type { MoruSize, WindowSize } from '../model/body';
import type { KeptPlace } from '../model/kept-place';
import { useKeptPlace } from '../model/moru-preferences';
import { standingSpot, type MoruSpot } from '../model/standing-spot';

/** Marks what is his own, so he is never moved off himself. */
export const HIS_OWN = 'data-moru-own';

/**
 * Where he is drawn on this screen. Read again when he is dropped, his size or the window changes, or
 * `arrival` does (a screen that has just been drawn); never while the page scrolls. `readAgain` is for
 * his return: what stood on the screen while the panel was open is no longer where it was.
 */
export function useMoruSpot(chosen: MoruSize, arrival: string): { spot: MoruSpot | null; readAgain: () => MoruSpot | null } {
  const kept = useKeptPlace();
  const window = useWindowSize();
  const [spot, setSpot] = useState<MoruSpot | null>(null);
  const readAgain = useCallback(() => {
    const read = readSpot(kept, chosen, window);
    setSpot(read);
    return read;
  }, [kept, chosen, window]);
  useLayoutEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the place depends on where the page's own controls were laid out, known only after the commit
    readAgain();
  }, [readAgain, arrival]);
  return { spot, readAgain };
}

function readSpot(kept: KeptPlace | null, chosen: MoruSize, window: WindowSize): MoruSpot | null {
  if (window.width === 0) return null;
  const controls = readPageControls(window, (element) => element.closest(`[${HIS_OWN}]`) !== null);
  return standingSpot(kept, chosen, { window, rail: readRailRoom(), mapLineTop: readMapLineTop(), controls });
}
