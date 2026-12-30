import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import { holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { GLIDE } from '../../lib/play/light';
import type { Box, Carried, Places } from '../../lib/play/moments';
import { placeAt } from '../../lib/play/pictures';

/** A mouse that moves this far carries; a finger must rest first, so that a scroll that begins on the row stays a scroll. */
const FAR_ENOUGH = 6;
const REST_MS = 260;
/** The browser sends a click after a drag ends; it is not a press. */
const MUTED_MS = 250;
const CARRY_MS = 560;
const OVER_AT_MS = 430;
const LIES_MS = 150;

const isInside = (x: number, y: number, [left, top, width, height]: Box) => x >= left && x <= left + width && y >= top && y <= top + height;

interface Carrying {
  places: Places | null;
  /** The branches are on the screen and one may be lifted. */
  isOpen: boolean;
  frame: RefObject<HTMLElement | null>;
  plate: RefObject<HTMLElement | null>;
  onDropped: () => void;
  /** Let go of beside main. */
  onMissed: () => void;
}

/** A branch carried onto main, by hand or, after a press, by itself. */
export function useCarry(carrying: Carrying) {
  const latest = useLatestRef(carrying);
  const [carried, setCarried] = useState<Carried | null>(null);
  const isLifted = useRef(false);
  const mutedAt = useRef(Number.NEGATIVE_INFINITY);
  const letGo = useRef<() => void>(() => {});

  const end = useCallback((isDropped: boolean) => {
    letGo.current();
    letGo.current = () => {};
    isLifted.current = false;
    setCarried(null);
    if (isDropped) latest.current.onDropped();
  }, [latest]);

  useEffect(() => {
    const frame = carrying.frame.current;
    // Asked for before a finger comes down, or the browser has already begun to scroll.
    const keepStill = (event: TouchEvent) => { if (isLifted.current && event.cancelable) event.preventDefault(); };
    frame?.addEventListener('touchmove', keepStill, { passive: false });
    return () => {
      frame?.removeEventListener('touchmove', keepStill);
      letGo.current();
    };
  }, [carrying.frame]);

  const carryByItself = () => {
    const { places, plate } = latest.current;
    if (!places || !plate.current || isLifted.current) return;
    const { row, drop, plate: [width, height] } = places.carry;
    isLifted.current = true;
    setCarried('lifted');
    const from = placeAt(row[0] + 70, row[1] - 4);
    const to = placeAt(drop[0] + drop[2] - width - 14, drop[1] + drop[3] - height / 2 - 6);
    const run = plate.current.animate([{ transform: from }, { transform: to }], { duration: CARRY_MS, delay: 60, easing: GLIDE, fill: 'both' });
    const waits: CancelDelay[] = [holdFor(() => setCarried('over'), OVER_AT_MS), holdFor(() => end(true), CARRY_MS + 60 + LIES_MS)];
    letGo.current = () => {
      waits.forEach((cancel) => cancel());
      run.cancel();
    };
  };

  const onPointerDown = (down: ReactPointerEvent<HTMLElement>) => {
    const { places, isOpen, frame } = latest.current;
    if (!isOpen || !places || down.button !== 0 || isLifted.current) return;
    const isTouch = down.pointerType === 'touch';
    const held = down.currentTarget;
    const { drop, plate: [width, height] } = places.carry;
    let rest: CancelDelay = () => {};

    const follow = ({ clientX, clientY }: { clientX: number; clientY: number }) => {
      const room = frame.current!.getBoundingClientRect();
      const scale = room.width / places.size[0];
      const [x, y] = [(clientX - room.left) / scale, (clientY - room.top) / scale];
      if (latest.current.plate.current) latest.current.plate.current.style.transform = placeAt(x - width / 4, y - height * 0.6);
      setCarried(isInside(x, y, drop) ? 'over' : 'lifted');
      return isInside(x, y, drop);
    };
    const lift = (point: { clientX: number; clientY: number }) => {
      isLifted.current = true;
      held.setPointerCapture(down.pointerId);
      follow(point);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      if (isLifted.current) return void follow(event);
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) <= FAR_ENOUGH) return;
      if (isTouch) end(false);
      else lift(event);
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      if (!isLifted.current) return end(false);
      mutedAt.current = performance.now();
      const isDropped = event.type === 'pointerup' && follow(event);
      end(isDropped);
      if (event.type === 'pointerup' && !isDropped) latest.current.onMissed();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', release);
    addEventListener('pointercancel', release);
    letGo.current = () => {
      rest();
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', release);
    };
    if (isTouch) rest = holdFor(() => lift(down), REST_MS);
  };

  useScreenEscape(carried !== null, () => {
    if (!isLifted.current) return false;
    end(false);
    return true;
  });

  return {
    carried,
    carryByItself,
    onPointerDown,
    /** A press that is really the end of a drag, or comes while a branch is carried. */
    isBusy: () => isLifted.current || performance.now() - mutedAt.current < MUTED_MS,
    putDown: () => end(false),
  };
}
