import { useCallback, useLayoutEffect, useRef, useState, type RefCallback } from 'react';
import { createFrameLoop } from '@/shared/lib/scheduling/frame-loop';

/** The map's own controls in the corner the panel can grow down to. */
const CORNER = '[data-map-corner="bottom-right"]';

/** Hides the corner controls only while the panel covers them. */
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
    const corner = document.querySelector<HTMLElement>(CORNER);
    const position = () => {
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
      if (corner) corner.style.visibility = '';
    };
  }, [version]);
  return attach;
}
