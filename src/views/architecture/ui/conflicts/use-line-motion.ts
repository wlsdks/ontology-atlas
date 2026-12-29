import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import { MOTION } from '@/shared/motion';
import { easeMotion } from '@/shared/motion/ease';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { frameTween } from '@/shared/lib/scheduling/frame-loop';

import { between, pathOf, type LineShape, type MapLine } from './merge-lines';

const SETTLE_MS = MOTION.settle.duration * 1000;

interface Redrawing {
  from: ReadonlyMap<string, LineShape>;
  progress: number;
  stop: () => void;
}

/** Where each line stood, by its own key and, for one with a new end, by its row. */
function placesOf(lines: readonly MapLine[]): ReadonlyMap<string, LineShape> {
  const places = new Map<string, LineShape>();
  for (const line of lines) {
    places.set(line.key, line);
    if (!places.has(line.row)) places.set(line.row, line);
  }
  return places;
}

/**
 * Draws each line from its old end to its new one after a new comparison (`readAtMs`), and at once for
 * everything else: a window that grows, or a row that opens. Lines are the `path[data-line]` of `svgRef`.
 */
export function useLineMotion(svgRef: RefObject<SVGSVGElement | null>, lines: readonly MapLine[], readAtMs: number): void {
  const isStill = usePrefersReducedMotion();
  const drawn = useRef({ lines, readAtMs });
  const redrawing = useRef<Redrawing | null>(null);

  useLayoutEffect(() => {
    const last = drawn.current;
    drawn.current = { lines, readAtMs };
    const draw = () => {
      const run = redrawing.current;
      if (!run) return;
      const paths = new Map([...(svgRef.current?.querySelectorAll<SVGPathElement>('path[data-line]') ?? [])].map((path) => [path.dataset.line, path]));
      for (const line of drawn.current.lines) {
        const from = run.from.get(line.key) ?? run.from.get(line.row) ?? line;
        paths.get(line.key)?.setAttribute('d', pathOf(between(from, line, easeMotion(run.progress))));
      }
    };
    if (last.readAtMs !== readAtMs && !isStill) {
      redrawing.current?.stop();
      const run: Redrawing = {
        from: placesOf(last.lines),
        progress: 0,
        stop: frameTween(SETTLE_MS, (progress) => {
          run.progress = progress;
          draw();
          if (progress === 1) redrawing.current = null;
        }),
      };
      redrawing.current = run;
    }
    draw();
  }, [svgRef, lines, readAtMs, isStill]);

  useEffect(
    () => () => {
      redrawing.current?.stop();
      redrawing.current = null;
    },
    [],
  );
}
