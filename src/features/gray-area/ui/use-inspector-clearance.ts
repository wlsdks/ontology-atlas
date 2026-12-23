import { useCallback, useLayoutEffect, useRef, useState, type RefCallback } from 'react';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

/** The map's own controls in the corner the panel can grow down to. */
const CORNER = '[data-map-corner="bottom-right"]';

/** Keeps the panel under the map's toolbar, and hides the corner controls only while it covers them. */
export function useInspectorClearance(): RefCallback<HTMLElement> {
  const panelRef = useRef<HTMLElement | null>(null);
  const [version, setVersion] = useState(0);
  const attach = useCallback((node: HTMLElement | null) => {
    panelRef.current = node;
    setVersion(value => value + 1);
  }, []);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const toolbar = document.querySelector<HTMLElement>('[data-popover-boundary="free-map"]');
    const corner = document.querySelector<HTMLElement>(CORNER);
    const position = () => {
      if (toolbar) {
        const scale = Number(getComputedStyle(panel).zoom) || 1;
        const inset = parseFloat(getComputedStyle(toolbar).rowGap) || 0;
        const top = toolbar.getBoundingClientRect().bottom / scale + inset;
        panel.style.top = `${top}px`;
        panel.style.maxHeight = `calc(100dvh / ${scale} - ${top}px - var(--map-panel-bottom-reserve))`;
      }
      if (corner) {
        const over = panel.getBoundingClientRect();
        const under = corner.getBoundingClientRect();
        const covered = over.bottom > under.top && over.left < under.right && over.right > under.left;
        corner.style.visibility = covered ? 'hidden' : '';
      }
    };
    const frames = createFrameLoop(() => { position(); });
    const schedule = () => {
      frames.request();
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    if (toolbar) observer.observe(toolbar);
    if (corner) observer.observe(corner);
    window.addEventListener('resize', schedule);
    // Opening the conversation moves the panel aside without resizing it.
    panel.addEventListener('transitionend', schedule);
    position();
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      panel.removeEventListener('transitionend', schedule);
      frames.stop();
      panel.style.removeProperty('top');
      panel.style.removeProperty('max-height');
      if (corner) corner.style.visibility = '';
    };
  }, [version]);
  return attach;
}
