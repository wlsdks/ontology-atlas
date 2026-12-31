import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';

import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';

/** A press that moves less than this is a press. */
const SLACK_PX = 5;

interface Held {
  key: string;
  startPx: number;
  boxes: { key: string; from: number; to: number }[];
}

interface Dragged {
  key: string;
  byPx: number;
  /** Where it would stand. */
  to: number;
  /** How far the ones it passes give way. */
  stepPx: number;
}

/** Moves one of several along their row or column by the pointer; the others give way as its edge passes their middle. Escape puts it back. */
export function useLineDrag({ axis, keys, nodes, gapPx, onArrange }: {
  axis: 'x' | 'y';
  /** Those that stand in the line, in order. */
  keys: readonly string[];
  nodes: RefObject<ReadonlyMap<string, HTMLElement>>;
  /** Between two of them; one of its own for each where they differ. */
  gapPx: number | ((key: string) => number);
  onArrange: (keys: readonly string[], moved: string) => void;
}) {
  const held = useRef<Held | null>(null);
  /** The press that ends a drag is no press on what was dragged. */
  const wasDragged = useRef(false);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  /** What the last move said: the button may be let go before that move is drawn. */
  const latest = useRef<Dragged | null>(null);
  const tell = (next: Dragged | null) => {
    latest.current = next;
    setDragged(next);
  };
  const cancel = () => {
    held.current = null;
    tell(null);
  };
  useEscapeLayer({ open: dragged !== null, onEscape: cancel });
  // One that comes or goes under the hand moves the others, and the places measured at the press are no longer theirs.
  const line = keys.join('\n');
  useLayoutEffect(() => {
    if (held.current === null) return;
    held.current = null;
    latest.current = null;
    setDragged(null);
  }, [line]);

  const along = (event: PointerEvent) => (axis === 'x' ? event.clientX : event.clientY);
  const at = (key: string) => keys.indexOf(key);
  const offsetOf = (key: string): number => {
    if (dragged === null) return 0;
    if (dragged.key === key) return dragged.byPx;
    const from = at(dragged.key);
    const own = at(key);
    if (own > from && own <= dragged.to) return -dragged.stepPx;
    if (own < from && own >= dragged.to) return dragged.stepPx;
    return 0;
  };

  const handlersOf = (key: string) => ({
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      wasDragged.current = false;
      if (event.button !== 0 || event.ctrlKey || event.pointerType === 'touch') return;
      // A captured pointer's click would land on the tab, not on its cross.
      if ((event.target as Element).closest('[data-tab-close]')) return;
      const boxes = keys.flatMap((one) => {
        const box = nodes.current.get(one)?.getBoundingClientRect();
        return box ? [{ key: one, ...(axis === 'x' ? { from: box.left, to: box.right } : { from: box.top, to: box.bottom }) }] : [];
      });
      held.current = { key, startPx: along(event), boxes };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const press = held.current;
      if (!press) return;
      // The button was let go where nothing told of it.
      if (event.buttons === 0) return cancel();
      const wanted = along(event) - press.startPx;
      if (latest.current === null && Math.abs(wanted) < SLACK_PX) return;
      const own = press.boxes.find((box) => box.key === press.key);
      const first = press.boxes[0];
      const last = press.boxes.at(-1);
      if (!own || !first || !last) return;
      wasDragged.current = true;
      const byPx = Math.max(first.from - own.from, Math.min(last.to - own.to, wanted));
      // By its leading edge: a long one's middle never comes before that of a short one at the end of the line.
      const isBefore = (box: Held['boxes'][number]) => {
        const middle = (box.from + box.to) / 2;
        return box.from < own.from ? middle <= own.from + byPx : middle < own.to + byPx;
      };
      const to = press.boxes.filter((box) => box !== own && isBefore(box)).length;
      tell({ key: press.key, byPx, to, stepPx: own.to - own.from + (typeof gapPx === 'number' ? gapPx : gapPx(press.key)) });
    },
    onPointerUp: () => {
      held.current = null;
      const moved = latest.current;
      if (moved === null) return;
      if (moved.to !== at(moved.key)) {
        const others = keys.filter((one) => one !== moved.key);
        onArrange(others.toSpliced(moved.to, 0, moved.key), moved.key);
      }
      tell(null);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
  });
  /** Whether this press is only the end of a drag. The keyboard's never is. */
  const endsDrag = ({ detail }: MouseEvent): boolean => {
    const ends = wasDragged.current && detail > 0;
    wasDragged.current = false;
    return ends;
  };

  return { draggedKey: dragged?.key ?? null, offsetOf, handlersOf, endsDrag };
}
