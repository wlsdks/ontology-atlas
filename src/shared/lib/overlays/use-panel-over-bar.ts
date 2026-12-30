import { useEffect, useRef, type RefObject } from 'react';

import type { BarPanelSwitch } from '../work-status/bar-panels';
import { useEscapeLayer } from './escape-layers';

/**
 * How a panel that rises from the bar takes the keyboard and closes: by Escape and by a press beside it. `place` is the
 * `data-place` of the presses in the bar that open it, which toggle by themselves; what opened from inside the panel is a part of it.
 */
export function usePanelOverBar(panel: BarPanelSwitch, isOpen: boolean, place: string): RefObject<HTMLElement | null> {
  const root = useRef<HTMLElement>(null);
  const onEscape = () => {
    panel.close();
    // The keyboard goes back to the press that opened it, unless it is already elsewhere.
    if (root.current?.contains(document.activeElement)) document.querySelector<HTMLElement>(`[data-place="${place}"]`)?.focus({ preventScroll: true });
  };
  useEscapeLayer({ open: isOpen, onEscape, within: [root] });
  useEffect(() => {
    if (!isOpen) return undefined;
    const partOfIt = `[data-place="${place}"], [data-transient-surface], [role="dialog"], [role="listbox"]`;
    const onPress = ({ target }: PointerEvent) => {
      if (target instanceof Element && !target.closest(partOfIt)) panel.close();
    };
    document.addEventListener('pointerdown', onPress, true);
    root.current?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [isOpen, panel, place]);
  return root;
}
