import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';

import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { cellSheetUrl } from '../model/figure-clips';
import { moruRestMovesPreference } from '../model/moru-preferences';
import { pagePlace, useIsSeated } from '../model/page-place';
import { useDecoded } from '../ui/MoruSprite';
import { useRestLife } from '../ui/use-rest-life';
import { LEDGE_CELL, LEDGE_SIZE } from './ledge-place';
import { createLedgeWalk, type LedgeWalk } from './ledge-walk';

const SHEETS = (['blink', 'galumph-left', 'glide', 'monitor-read', 'nod-off'] as const).map((clip) => cellSheetUrl(clip, LEDGE_SIZE));

interface MoruOnLedgeProps {
  act: 'reads' | 'slides' | 'walks';
  /** Names the place he goes to; he sets out when it changes. `home` is where he rests. */
  goal: string;
  /** Where that is from the left of his parent, whose top edge is the ledge. */
  goalX: () => number;
  slideFromX: () => number;
  onSlid: () => void;
  /** What scrolls the ledge. */
  scroller: RefObject<HTMLElement | null>;
}

/**
 * Moru on the top edge of something wide. What he points at has to be said beside him. While he can be
 * seen there he is the door to the talk, in place of the Moru in the corner; while he sits in the talk's
 * open panel he is not drawn here.
 */
export function MoruOnLedge({ act, goal, goalX, slideFromX, onSlid, scroller }: MoruOnLedgeProps) {
  const mover = useRef<HTMLSpanElement>(null);
  const figure = useRef<HTMLSpanElement>(null);
  const strip = useRef<HTMLSpanElement>(null);
  const door = useRef<HTMLSpanElement>(null);
  const walk = useRef<LedgeWalk | null>(null);
  const isSeen = useRef(true);
  const stoodFor = useRef<{ act: MoruOnLedgeProps['act']; goal: string } | null>(null);
  const isStill = usePrefersReducedMotion();
  const isSeated = useIsSeated();
  const restMoves = moruRestMovesPreference.use();
  useDecoded(SHEETS);

  useLayoutEffect(() => {
    walk.current = createLedgeWalk({ mover: mover.current!, figure: figure.current!, strip: strip.current! });
    stoodFor.current = null;
    return () => walk.current?.stop();
  }, []);

  const go = useEffectEvent(() => {
    const moru = walk.current!;
    const before = stoodFor.current;
    stoodFor.current = { act, goal };
    if (act === 'reads') return moru.read(goalX(), isStill);
    if (isStill || !isSeen.current) {
      moru.stand(goalX());
      if (act === 'slides') onSlid();
    } else if (act === 'slides') moru.slide(slideFromX(), goalX(), onSlid);
    else if (before === null || isSeated) moru.stand(goalX());
    else if (before.goal === goal) moru.settle(goalX());
    else moru.walkTo(goalX());
  });
  useLayoutEffect(() => go(), [act, goal, isStill]);

  const settle = useEffectEvent(() => {
    if (act !== 'reads') walk.current?.settle(goalX());
    if (act === 'slides') onSlid();
  });
  const follow = useEffectEvent(() => {
    if (act === 'reads') walk.current?.read(goalX(), isStill);
    else if (act === 'walks' && goal !== 'home') (isStill || isSeated ? walk.current?.stand : walk.current?.walkTo)?.(goalX());
  });
  useEffect(() => {
    const ledge = mover.current!.parentElement!;
    const scrolled = scroller.current;
    let width = ledge.clientWidth;
    const resized = new ResizeObserver(() => {
      if (ledge.clientWidth === width) return;
      width = ledge.clientWidth;
      if (act === 'reads') follow();
      else settle();
    });
    resized.observe(ledge);
    const hidden = () => {
      if (document.visibilityState === 'hidden') settle();
    };
    const seen = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      isSeen.current = entry?.isIntersecting ?? true;
      if (!isSeen.current) settle();
    });
    seen?.observe(ledge);
    scrolled?.addEventListener('scroll', follow, { passive: true });
    document.addEventListener('visibilitychange', hidden);
    return () => {
      resized.disconnect();
      seen?.disconnect();
      scrolled?.removeEventListener('scroll', follow);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [scroller, act]);

  useLayoutEffect(() => {
    let leave: (() => void) | null = pagePlace.take(door.current!);
    const inView = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      if (!entries.at(-1)!.isIntersecting) {
        leave?.();
        leave = null;
      } else leave ??= pagePlace.take(door.current!);
    });
    inView?.observe(figure.current!);
    return () => {
      inView?.disconnect();
      leave?.();
    };
  }, []);

  useRestLife(act === 'walks' && goal === 'home' && restMoves && !isStill && !isSeated, strip, (move) => {
    if (isSeen.current) walk.current?.rest(move);
  });

  return (
    <span ref={mover} data-testid="moru-on-ledge" className="group/ledge pointer-events-none absolute top-0 left-0 z-20 block">
      <span ref={figure} aria-hidden style={LEDGE_CELL} className={cn('absolute block overflow-hidden transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)] group-has-[button:hover]/ledge:-translate-y-px group-has-[button:active]/ledge:translate-y-0', isSeated && 'opacity-0')}>
        <span ref={strip} className="block bg-no-repeat [image-rendering:pixelated]" />
      </span>
      <span ref={door} className="absolute block" />
    </span>
  );
}
