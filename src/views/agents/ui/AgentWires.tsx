import { useEffect, useRef, useState, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { cn } from '@/shared/lib/cn';
import { FeatureStagePulse } from '@/shared/ui';

import type { Wire } from '../model/agent-paths';
import { wirePaths } from '../model/agent-wires';

interface Geometry {
  widthPx: number;
  heightPx: number;
  paths: string[];
  /** The first measure of this mount: solid wires draw in, staggered, over `--motion-slow`. */
  arriving: boolean;
}

/** The light that runs a solid wire, as the folder picture always ran it: after the wires, one by one. */
const PULSE_DELAY_S = 0.3;
const PULSE_STAGGER_S = 0.18;

/**
 * One wire per row from the row's centre to the folder tile, read from the rows and the tile as
 * laid out, so a row that wraps or a window that narrows moves its wire with it. Solid wires draw
 * once on arrival, staggered; one that turns solid later closes over `--motion-settle`.
 */
export function AgentWires({
  rows,
  rowsRef,
  tileRef,
}: {
  rows: readonly { id: string; wire: Wire }[];
  rowsRef: RefObject<HTMLElement | null>;
  tileRef: RefObject<HTMLElement | null>;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const reduced = usePrefersReducedMotion();
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [engaged, setEngaged] = useState(false);
  const measuredRef = useRef(false);
  const rowKey = rows.map((row) => row.id).join(' ');

  /* A passive effect: the folder tile is a later sibling, whose ref is attached after this component's layout effects. */
  useEffect(() => {
    const box = boxRef.current;
    const list = rowsRef.current;
    const tile = tileRef.current;
    if (!box || !list || !tile) return;
    const measure = () => {
      const frame = box.getBoundingClientRect();
      const tileBox = tile.getBoundingClientRect();
      const centres = [...list.querySelectorAll<HTMLElement>('[data-agent-row]')].map((row) => {
        const rowBox = row.getBoundingClientRect();
        return rowBox.top + rowBox.height / 2 - frame.top;
      });
      const folderY = tileBox.top + tileBox.height / 2 - frame.top;
      const widthPx = tileBox.left - frame.left;
      const arriving = !measuredRef.current;
      measuredRef.current = true;
      setGeometry({ widthPx, heightPx: frame.height, paths: wirePaths(centres, folderY, widthPx), arriving });
    };
    /* `observe` reports each element once at once, so the first measure needs no direct call. */
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(list);
    observer.observe(tile);
    return () => observer.disconnect();
  }, [rowKey, rowsRef, tileRef]);

  /* After the first measure, a wire that turns solid is a connection made here, not an arrival. */
  const arriving = geometry?.arriving ?? true;

  return (
    <div
      ref={boxRef}
      aria-hidden
      className="relative min-w-0"
      onPointerEnter={() => setEngaged(true)}
      onPointerLeave={() => setEngaged(false)}
    >
      {geometry ? (
        <svg className="absolute inset-0 overflow-visible" width={geometry.widthPx} height={geometry.heightPx}>
          {rows.map((row, index) => {
            const d = geometry.paths[index];
            if (!d || !row.wire) return null;
            const solid = row.wire === 'solid';
            return (
              <g key={`${row.id}:${row.wire}`} data-testid={`agents-wire-${row.id}`} data-wire={row.wire}>
                <path
                  d={d}
                  fill="none"
                  strokeLinecap="round"
                  pathLength={solid ? 1 : undefined}
                  strokeDasharray={solid ? 1 : '4 4'}
                  style={solid ? { transitionDelay: arriving ? `calc(var(--motion-stagger) * ${index})` : undefined } : undefined}
                  className={cn(
                    solid
                      ? cn(
                          'stroke-[color:var(--color-indigo-line-a90)] stroke-[1.5] [stroke-dashoffset:0] starting:[stroke-dashoffset:1] transition-[stroke-dashoffset] ease-[var(--motion-ease)]',
                          arriving ? 'duration-[var(--motion-slow)]' : 'duration-[var(--motion-settle)]',
                        )
                      : 'stroke-[color:var(--color-indigo-line-a40)] stroke-[1.25]',
                  )}
                />
                {solid ? <FeatureStagePulse d={d} delay={PULSE_DELAY_S + index * PULSE_STAGGER_S} engaged={engaged} reduced={reduced} /> : null}
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}
