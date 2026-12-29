import { useRef, useState, type PointerEvent, type RefObject } from 'react';

import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';

/** A press that moves less than this is a press. */
const SLACK_PX = 5;

interface Held {
  key: string;
  startX: number;
  boxes: { key: string; left: number; right: number }[];
}

interface Dragged {
  key: string;
  byPx: number;
  /** Where it would stand. */
  to: number;
  /** How far the tabs it passes give way. */
  stepPx: number;
}

/** Moves a tab along its row by the pointer; the others give way as its edge passes their middle. Escape puts it back. */
export function useTabDrag({ keys, tabNodes, gapPx, onArrange }: {
  /** The tabs that stand in the row, in order. */
  keys: readonly string[];
  tabNodes: RefObject<Map<string, HTMLElement>>;
  gapPx: number;
  onArrange: (keys: readonly string[]) => void;
}) {
  const held = useRef<Held | null>(null);
  /** The press that ends a drag is no press on the tab. */
  const wasDragged = useRef(false);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const cancel = () => {
    held.current = null;
    setDragged(null);
  };
  useEscapeLayer({ open: dragged !== null, onEscape: cancel });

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
        const box = tabNodes.current.get(one)?.getBoundingClientRect();
        return box ? [{ key: one, left: box.left, right: box.right }] : [];
      });
      held.current = { key, startX: event.clientX, boxes };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const press = held.current;
      if (!press) return;
      const wanted = event.clientX - press.startX;
      if (dragged === null && Math.abs(wanted) < SLACK_PX) return;
      const own = press.boxes.find((box) => box.key === press.key);
      const first = press.boxes[0];
      const last = press.boxes.at(-1);
      if (!own || !first || !last) return;
      wasDragged.current = true;
      const byPx = Math.max(first.left - own.left, Math.min(last.right - own.right, wanted));
      // By its leading edge: a wide tab's middle never comes before that of a narrow one at the end of the row.
      const isBefore = (box: Held['boxes'][number]) => {
        const middle = (box.left + box.right) / 2;
        return box.left < own.left ? middle <= own.left + byPx : middle < own.right + byPx;
      };
      const to = press.boxes.filter((box) => box !== own && isBefore(box)).length;
      setDragged({ key: press.key, byPx, to, stepPx: own.right - own.left + gapPx });
    },
    onPointerUp: () => {
      held.current = null;
      if (dragged === null) return;
      if (dragged.to !== at(dragged.key)) {
        const others = keys.filter((one) => one !== dragged.key);
        onArrange(others.toSpliced(dragged.to, 0, dragged.key));
      }
      setDragged(null);
    },
    onPointerCancel: cancel,
  });

  return { draggedKey: dragged?.key ?? null, offsetOf, handlersOf, wasDragged };
}
