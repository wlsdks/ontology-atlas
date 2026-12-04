import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ChartAnchor, ChartLine } from '../../model/chart-press';
import { holdingAnchor } from './HoldingMarks';

interface DrawnLine {
  key: string;
  tone: ChartLine['tone'];
  path: string;
}

/** The element an anchor names inside `root`: the holding's mark when drawn there, else its place. */
function anchorElement(root: HTMLElement, anchor: ChartAnchor): HTMLElement | null {
  const select = (name: string) => root.querySelector<HTMLElement>(`[data-chart-anchor="${CSS.escape(name)}"]`);
  return (anchor.holding ? select(holdingAnchor(anchor.place, anchor.holding)) : null) ?? select(`place:${anchor.place}`);
}

/**
 * A curve from one box's edge to the other's, leaving along the axis the two are further apart on,
 * in `root`'s coordinates.
 */
export function linePath(from: DOMRect, to: DOMRect, root: DOMRect): string {
  const a = { x: from.left + from.width / 2 - root.left, y: from.top + from.height / 2 - root.top };
  const b = { x: to.left + to.width / 2 - root.left, y: to.top + to.height / 2 - root.top };
  if (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)) {
    const sign = b.x >= a.x ? 1 : -1;
    const start = { x: a.x + (sign * from.width) / 2, y: a.y };
    const end = { x: b.x - (sign * to.width) / 2, y: b.y };
    const bend = Math.max(24, Math.abs(end.x - start.x) / 2) * sign;
    return `M${start.x},${start.y} C${start.x + bend},${start.y} ${end.x - bend},${end.y} ${end.x},${end.y}`;
  }
  const sign = b.y >= a.y ? 1 : -1;
  const start = { x: a.x, y: a.y + (sign * from.height) / 2 };
  const end = { x: b.x, y: b.y - (sign * to.height) / 2 };
  const bend = Math.max(24, Math.abs(end.y - start.y) / 2) * sign;
  return `M${start.x},${start.y} C${start.x},${start.y + bend} ${end.x},${end.y - bend} ${end.x},${end.y}`;
}

/** One line: drawn from its first end to its second once when it appears, its ends moved after. */
function OverlayLine({ line }: { line: DrawnLine }) {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <path
      d={line.path}
      pathLength={1}
      data-testid="organization-chart-line"
      data-tone={line.tone}
      strokeDasharray="1"
      strokeDashoffset={drawn ? 0 : 1}
      className={cn(
        'fill-none stroke-[1.5] [transition:stroke-dashoffset_var(--motion-slow)_var(--motion-ease)] motion-reduce:transition-none',
        line.tone === 'tension' ? 'stroke-[color:var(--color-organization-tension)]' : 'stroke-[color:var(--color-organization-past-due)]',
      )}
    />
  );
}

/**
 * The press's lines over the chart, measured from the elements' own boxes and measured again when
 * the chart resizes or anything scrolls. Nothing is drawn at rest.
 */
export function ChartLineOverlay({ rootRef, lines }: { rootRef: RefObject<HTMLElement | null>; lines: readonly ChartLine[] }) {
  const [drawn, setDrawn] = useState<DrawnLine[]>([]);
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || lines.length === 0) {
      setDrawn([]);
      return;
    }
    const measure = () => {
      const box = root.getBoundingClientRect();
      const next: DrawnLine[] = [];
      for (const line of lines) {
        const from = anchorElement(root, line.from);
        const to = anchorElement(root, line.to);
        if (!from || !to || from === to) continue;
        next.push({ key: line.key, tone: line.tone, path: linePath(from.getBoundingClientRect(), to.getBoundingClientRect(), box) });
      }
      setDrawn(next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [lines, rootRef]);
  if (drawn.length === 0) return null;
  return (
    <svg aria-hidden data-testid="organization-chart-lines" className="pointer-events-none absolute inset-0 size-full overflow-visible">
      {drawn.map((line) => <OverlayLine key={line.key} line={line} />)}
    </svg>
  );
}
