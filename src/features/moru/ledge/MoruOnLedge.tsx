import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';

import { MORU_BODY } from '../model/body';
import { cellSheetUrl } from '../model/figure-clips';
import { moruRestMovesPreference } from '../model/moru-preferences';
import { useDecoded } from '../ui/MoruSprite';
import { useRestLife } from '../ui/use-rest-life';
import { createLedgeWalk, type LedgeWalk } from './ledge-walk';

const { feet } = MORU_BODY[64];
const ABOVE_THE_LEDGE_PX = 3;
const CORNER = { left: -feet.x, top: -(feet.y + ABOVE_THE_LEDGE_PX), width: 64, height: 64 };
const SHEETS = (['blink', 'galumph-left', 'glide', 'monitor-read', 'nod-off'] as const).map((clip) => cellSheetUrl(clip, 64));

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

/** Moru on the top edge of something wide. A drawing: what he points at has to be said beside him. */
export function MoruOnLedge({ act, goal, goalX, slideFromX, onSlid, scroller }: MoruOnLedgeProps) {
  const mover = useRef<HTMLSpanElement>(null);
  const figure = useRef<HTMLSpanElement>(null);
  const strip = useRef<HTMLSpanElement>(null);
  const walk = useRef<LedgeWalk | null>(null);
  const isSeen = useRef(true);
  const stoodFor = useRef<{ act: MoruOnLedgeProps['act']; goal: string } | null>(null);
  const isStill = usePrefersReducedMotion();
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
    else if (before === null) moru.stand(goalX());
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
    else if (act === 'walks' && goal !== 'home') (isStill ? walk.current?.stand : walk.current?.walkTo)?.(goalX());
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

  useRestLife(act === 'walks' && goal === 'home' && restMoves && !isStill, strip, (move) => {
    if (isSeen.current) walk.current?.rest(move);
  });

  return (
    <span ref={mover} aria-hidden data-testid="moru-on-ledge" className="pointer-events-none absolute top-0 left-0 z-20 block">
      <span ref={figure} style={CORNER} className="absolute block overflow-hidden">
        <span ref={strip} className="block bg-no-repeat [image-rendering:pixelated]" />
      </span>
    </span>
  );
}
