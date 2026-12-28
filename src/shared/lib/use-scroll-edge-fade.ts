import { useCallback, useEffect, useRef, useState } from 'react';

const EDGE_FADE = 'var(--tabbar-edge-fade)';

/**
 * Fades the edge of a scroll box that has more content beyond it. Attach `scrollRef` to the box and
 * `contentRef` to its inner wrapper; `edge` and `mask` follow scrolling and resizing of either.
 * `isTopHeld`: a heading stays at the top of the box, which no fade may take.
 */
export function useScrollEdgeFade({ isTopHeld = false }: { isTopHeld?: boolean } = {}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [edge, setEdge] = useState({ top: false, bottom: false });
  const measure = useCallback(() => {
    const box = scrollRef.current;
    if (!box) return;
    const top = !isTopHeld && box.scrollTop > 1;
    const bottom = box.scrollTop < box.scrollHeight - box.clientHeight - 1;
    setEdge((previous) => (previous.top === top && previous.bottom === bottom ? previous : { top, bottom }));
  }, [isTopHeld]);
  useEffect(() => {
    const box = scrollRef.current;
    const content = contentRef.current;
    if (!box || !content) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, [measure]);
  const mask =
    edge.top && edge.bottom
      ? `linear-gradient(to bottom, transparent 0, black ${EDGE_FADE}, black calc(100% - ${EDGE_FADE}), transparent 100%)`
      : edge.bottom
        ? `linear-gradient(to bottom, black calc(100% - ${EDGE_FADE}), transparent 100%)`
        : edge.top
          ? `linear-gradient(to bottom, transparent 0, black ${EDGE_FADE})`
          : undefined;

  return { scrollRef, contentRef, edge, measure, mask };
}
