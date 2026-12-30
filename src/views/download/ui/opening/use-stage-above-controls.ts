import { useEffect, type RefObject } from 'react';
import type { Opening } from '../../lib/scene/openings';

/** The room every scene leaves at its foot: one line of controls and the space under it. */
const FOOT_PX = 44;

/**
 * Ends the stage higher by what the controls take beyond the room a scene leaves for them, so that
 * enlarged or wrapped text never stands on the picture's own words. Measured anew for each opening.
 */
export function useStageAboveControls(stage: RefObject<HTMLElement | null>, controls: RefObject<HTMLElement | null>, opening: Opening): void {
  useEffect(() => {
    const bar = controls.current;
    if (!bar) return;
    const fit = () => {
      const host = stage.current;
      const section = bar.offsetParent;
      if (!host || !section) return;
      // On a phone the controls stand under the stage, not on it.
      if (getComputedStyle(host).position !== 'absolute') {
        host.style.bottom = '';
        return;
      }
      const taken = section.clientHeight - bar.offsetTop;
      host.style.bottom = `${Math.max(0, taken - FOOT_PX)}px`;
    };
    const watch = new ResizeObserver(fit);
    watch.observe(bar);
    return () => watch.disconnect();
  }, [controls, opening, stage]);
}
