import { useCallback, useState } from 'react';

import { placeAnchoredPopover } from '@/shared/lib/overlays/anchored-popover';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';

const WIDTH_PX = 320;
const GAP_PX = 6;
const WINDOW_INSET_PX = 16;
const MAX_HEIGHT_PX = 480;

/** A menu under a press of the title bar, drawn on the body: inside the bar a press on it would move the window. */
export function useBarPopover() {
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway: true });
  const [style, setStyle] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const toggle = useCallback(
    (trigger: HTMLElement) => {
      if (!open) {
        const { left, top, width } = placeAnchoredPopover({
          trigger: trigger.getBoundingClientRect(),
          boundary: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight },
          width: WIDTH_PX,
          inset: WINDOW_INSET_PX,
          gap: GAP_PX,
        });
        setStyle({ left, top, width, maxHeight: Math.min(MAX_HEIGHT_PX, window.innerHeight - top - WINDOW_INSET_PX) });
      }
      setOpen(!open);
    },
    [open, setOpen],
  );
  const close = useCallback(() => setOpen(false), [setOpen]);
  return { isOpen: open, toggle, close, ref, surfaceRef, style };
}
