import { useEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react';

import { afterRest, type CancelDelay } from '@/shared/lib/scheduling/delays';

import { dotUnder, nearestDot, type FieldGeometry, type Point } from './field-geometry';
import type { Mark } from './field-marks';

/** How near the pointer must be to a lit dot, which is smaller than a hand can aim. */
const REACH_PX = 12;
/** The pointer rests this long before anything opens, so crossing the field opens nothing. */
const OPEN_REST_MS = 60;
/** An open card stays this long, so the pointer can move onto it. */
const LEAVE_REST_MS = 180;

export interface Pointed { dot: number; isLit: boolean }

export interface FieldPointer {
  pointed: Pointed | null;
  /** Keeps what is open open: the pointer is on the card. */
  stay: () => void;
  leave: () => void;
  close: () => void;
  litAt: (event: { clientX: number; clientY: number }) => number | null;
  handlers: { onPointerMove: (event: PointerEvent) => void; onPointerLeave: () => void };
}

/** The dot under the pointer in the field drawn in `box`: the nearest lit one within reach, else the grey one it stands on. */
export function useFieldPointer(box: RefObject<HTMLElement | null>, field: FieldGeometry, marks: readonly Mark[]): FieldPointer {
  const [held, setHeld] = useState<{ field: FieldGeometry; pointed: Pointed } | null>(null);
  const resting = useRef<CancelDelay | undefined>(undefined);
  /** `held` before it is drawn: the pointer may leave in the frame that opens a card. */
  const latest = useRef(held);
  const hold = (next: typeof held) => {
    latest.current = next;
    setHeld(next);
  };
  /** Escape closed this dot's card; it stays closed until the pointer finds another. */
  const dismissed = useRef<number | null>(null);
  useEffect(() => () => resting.current?.(), []);
  const lit = useMemo(() => marks.map(mark => mark.dot), [marks]);
  const pointed = held?.field === field ? held.pointed : null;

  const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const element = box.current!;
    const rect = element.getBoundingClientRect();
    const zoom = rect.width / element.offsetWidth || 1;
    return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
  };
  const turnTo = (next: Pointed | null) => {
    resting.current?.();
    const open = latest.current?.field === field ? latest.current.pointed : null;
    if (next?.dot === open?.dot && next?.isLit === open?.isLit) return;
    resting.current = afterRest(() => hold(next && { field, pointed: next }), open?.isLit ? LEAVE_REST_MS : OPEN_REST_MS);
  };
  const litAt = (event: { clientX: number; clientY: number }) => nearestDot(field, lit, pointOf(event), REACH_PX);

  return {
    pointed,
    stay: () => resting.current?.(),
    leave: () => turnTo(null),
    close: () => {
      resting.current?.();
      dismissed.current = pointed?.dot ?? null;
      hold(null);
    },
    litAt,
    handlers: {
      onPointerMove: event => {
        if (event.target instanceof Element && event.target.closest('button, [data-transient-surface]')) return;
        const litDot = litAt(event);
        const dot = litDot ?? dotUnder(field, pointOf(event));
        if (dot !== null && dot === dismissed.current) return;
        if (dot !== null) dismissed.current = null;
        turnTo(dot === null ? null : { dot, isLit: litDot !== null });
      },
      onPointerLeave: () => turnTo(null),
    },
  };
}
