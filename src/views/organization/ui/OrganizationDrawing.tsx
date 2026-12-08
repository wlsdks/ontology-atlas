import { useEffect, useState, type ComponentType } from 'react';
import { useTranslations } from 'use-intl';

import { RollingCount } from '@/features/work-run';
import { cn } from '@/shared/lib/cn';
import { WorkProgress } from '@/shared/motion/status-glyphs/WorkProgress';
import { controlClass } from '@/shared/ui';

import type { AccountPair, OrganizationCounts, OrganizationFigure, Selection } from '../model/organization-lists';
import { BASIS_ICON, type BasisName } from '@/widgets/organization-claim';

/** The drawing's own coordinates, in CSS pixels: it never scales, so its marks stay crisp. */
const WIDTH = 620;
const HEIGHT = 216;
const TILE = 56;
const TILE_TOP = 56;
const MID_Y = TILE_TOP + TILE / 2;
const CENTER: Record<BasisName, number> = { written: 100, said: 310, seen: 520 };
const NAME_TOP = TILE_TOP + TILE + 6;

type Point = readonly [number, number];
type Cubic = readonly [Point, Point, Point, Point];

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The part of a cubic between `t0` and `t1`, by de Casteljau. */
function cubicPart([p0, p1, p2, p3]: Cubic, t0: number, t1: number): Cubic {
  const head = (curve: Cubic, t: number): Cubic => {
    const [a, b, c, d] = curve;
    const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t);
    return [a, ab, abc, lerp(abc, bcd, t)];
  };
  const tail = (curve: Cubic, t: number): Cubic => {
    const [a, b, c, d] = curve;
    const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t);
    return [lerp(abc, bcd, t), bcd, cd, d];
  };
  const upTo = head([p0, p1, p2, p3], t1);
  return t0 <= 0 ? upTo : tail(upTo, t0 / t1);
}

function pointAt(curve: Cubic, t: number): Point {
  return cubicPart(curve, 0, t)[3];
}

/** Pixels per unit of `t` at the middle, so a break of so many pixels is a span of `t`. */
function speedAtMiddle([p0, p1, p2, p3]: Cubic): number {
  const x = 3 * (0.25 * (p1[0] - p0[0]) + 0.5 * (p2[0] - p1[0]) + 0.25 * (p3[0] - p2[0]));
  const y = 3 * (0.25 * (p1[1] - p0[1]) + 0.5 * (p2[1] - p1[1]) + 0.25 * (p3[1] - p2[1]));
  return Math.hypot(x, y) || 1;
}

const pathOf = ([a, b, c, d]: Cubic) => `M${a[0]} ${a[1]} C${b[0]} ${b[1]} ${c[0]} ${c[1]} ${d[0]} ${d[1]}`;
const reversed = ([a, b, c, d]: Cubic): Cubic => [d, c, b, a];
const straight = (from: Point, to: Point): Cubic => [from, lerp(from, to, 1 / 3), lerp(from, to, 2 / 3), to];

/** A loop standing on a mark's top edge. */
const loopAbove = (center: number): Cubic => [[center - 14, TILE_TOP], [center - 42, 0], [center + 42, 0], [center + 14, TILE_TOP]];

const CONNECTOR: Record<AccountPair, Cubic> = {
  'written-said': straight([CENTER.written + TILE / 2 + 8, MID_Y], [CENTER.said - TILE / 2 - 8, MID_Y]),
  'said-seen': straight([CENTER.said + TILE / 2 + 8, MID_Y], [CENTER.seen - TILE / 2 - 8, MID_Y]),
  'written-seen': [[CENTER.written + TILE / 2, TILE_TOP + TILE - 8], [250, 210], [370, 210], [CENTER.seen - TILE / 2, TILE_TOP + TILE - 8]],
  'said-said': loopAbove(CENTER.said),
  'written-written': loopAbove(CENTER.written),
  'seen-seen': loopAbove(CENTER.seen),
};

/** The two marks a pair joins, for its accessible name. */
const PAIR_SIDES: Record<AccountPair, readonly [BasisName, BasisName]> = {
  'written-said': ['written', 'said'],
  'said-seen': ['said', 'seen'],
  'written-seen': ['written', 'seen'],
  'said-said': ['said', 'said'],
  'written-written': ['written', 'written'],
  'seen-seen': ['seen', 'seen'],
};

const FIGURE_LABEL: Record<Exclude<OrganizationFigure, 'paper'>, 'secondhand' | 'notKnown' | 'pastDue'> = {
  secondhand: 'secondhand',
  notKnown: 'notKnown',
  pastDue: 'pastDue',
};

/** A pressed count reads as the one thing chosen: paper-white, like the page's primary action. */
const PRESSED_COUNT = 'border-[color:var(--color-text-primary)] bg-[color:var(--color-text-primary)] text-[color:var(--color-canvas)]';
/** A pressed figure keeps its card and gains a paper-white edge. */
const PRESSED_FIGURE = 'border-[color:var(--color-text-primary)] bg-[color:var(--color-overlay-2)]';

const FOCUS_RING = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/**
 * Drawn once on arrival: each half of a connector draws from its mark toward the middle and stops
 * at the break. Reduced motion is neutralised globally, so the lines are simply there.
 */
function useDrawnIn(): boolean {
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return drawn;
}

function Connector({ pair, count, drawn }: { pair: AccountPair; count: number; drawn: boolean }) {
  const curve = CONNECTOR[pair];
  const half = count > 0 ? (14 + 4 * String(count).length) / speedAtMiddle(curve) : 0;
  const halves = [cubicPart(curve, 0, 0.5 - half), reversed(cubicPart(curve, 0.5 + half, 1))];
  return (
    <g data-pair={pair} data-broken={count > 0 || undefined}>
      {halves.map((part, index) => (
        <path
          key={index}
          d={pathOf(part)}
          pathLength={1}
          fill="none"
          stroke={count > 0 ? 'var(--color-border-strong)' : 'var(--color-divider)'}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeDasharray="1 1"
          strokeDashoffset={drawn ? 0 : 1}
          className="[transition:stroke-dashoffset_var(--motion-expressive)_var(--motion-ease)]"
        />
      ))}
    </g>
  );
}

/**
 * The screen's one drawing: the three ways of knowing in a row, on paper (a page), said (a speech
 * mark) and seen (an eye). Each connector carries the number of places those two disagree, and one
 * with any is drawn broken where its count sits: the two accounts do not meet. Beside the row
 * stand the three figures. Every count with rows selects the list below.
 */
export function OrganizationDrawing({
  counts,
  selected,
  onSelect,
  running,
}: {
  counts: OrganizationCounts;
  selected: Selection;
  onSelect: (selection: Selection) => void;
  running: boolean;
}) {
  const t = useTranslations('organization');
  const drawn = useDrawnIn();
  const name = (basis: BasisName) => t(basis);
  const pairs = (['written-said', 'said-seen', 'written-seen', 'said-said', 'written-written', 'seen-seen'] as const)
    .filter((pair) => (pair === 'said-said' || pair === 'written-written' || pair === 'seen-seen' ? counts.pairs[pair] > 0 : true));

  const countAt = (pair: AccountPair) => {
    const count = counts.pairs[pair];
    const [x, y] = pointAt(CONNECTOR[pair], 0.5);
    const [left, right] = PAIR_SIDES[pair];
    const label = left === right
      ? t('gapSame', { count, basis: left })
      : t('gap', { count, left: name(left), right: name(right) });
    const style = { left: x, top: y };
    if (count === 0) {
      // A quiet zero beside the unbroken line, never a button: there is nothing to list.
      return (
        <span
          key={pair}
          data-testid={`organization-gap-${pair}`}
          data-count={0}
          aria-label={label}
          role="img"
          style={{ left: x, top: y - (pair === 'written-seen' ? -14 : 14) }}
          className="absolute -translate-x-1/2 -translate-y-1/2 text-label tabular-nums text-[color:var(--color-text-quaternary)]"
        >
          0
        </span>
      );
    }
    const pressed = selected === pair;
    return (
      <button
        key={pair}
        type="button"
        data-testid={`organization-gap-${pair}`}
        data-count={count}
        aria-pressed={pressed}
        aria-label={label}
        title={label}
        onClick={() => onSelect(pair)}
        style={style}
        className={controlClass({
          shape: 'pill',
          size: 'sm',
          active: pressed,
          className: cn(
            'absolute min-w-8 -translate-x-1/2 -translate-y-1/2 justify-center font-[var(--font-weight-strong)] tabular-nums',
            FOCUS_RING,
            pressed
              ? PRESSED_COUNT
              : 'bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-2)]',
          ),
        })}
      >
        <RollingCount value={count} />
      </button>
    );
  };

  const figure = (id: keyof typeof FIGURE_LABEL) => {
    const pressed = selected === id;
    return (
      <button
        key={id}
        type="button"
        data-testid={`organization-figure-${id}`}
        data-count={counts[id]}
        aria-pressed={pressed}
        onClick={() => onSelect(id)}
        className={controlClass({
          shape: 'card',
          active: pressed,
          className: cn(
            'atlas-touch-floor h-[4.25rem] min-w-0 flex-col items-start justify-center gap-0.5 px-4 text-left',
            FOCUS_RING,
            pressed ? PRESSED_FIGURE : 'bg-[color:var(--color-overlay-1)] hover:bg-[color:var(--color-overlay-2)]',
          ),
        })}
      >
        <RollingCount
          value={counts[id]}
          className="text-display leading-display-tight font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]"
        />
        <span className={cn('max-w-full truncate text-body', pressed ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
          {t(FIGURE_LABEL[id])}
        </span>
      </button>
    );
  };

  const paperPressed = selected === 'paper';
  return (
    <div
      role="group"
      aria-label={t('title')}
      data-testid="organization-drawing"
      data-running={running || undefined}
      className="grid min-w-0 gap-x-8 gap-y-4 @[60rem]/organization:grid-cols-[38.75rem_minmax(12rem,1fr)]"
    >
      <figure className="m-0 flex min-w-0 flex-col gap-2">
        <figcaption data-testid="organization-drawing-caption" className="text-label leading-label text-[color:var(--color-text-secondary)]">
          {t('drawingCaption')}
        </figcaption>
        <div className="relative h-[13.5rem] w-[38.75rem] max-w-full flex-none">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden className="absolute inset-0 h-full w-full overflow-visible">
            {pairs.map((pair) => <Connector key={pair} pair={pair} count={counts.pairs[pair]} drawn={drawn} />)}
          </svg>
          {(Object.keys(CENTER) as BasisName[]).map((basis) => {
            const Icon: ComponentType<{ size?: number; strokeWidth?: number; 'aria-hidden'?: boolean }> = BASIS_ICON[basis];
            return (
              <div
                key={basis}
                data-testid={`organization-mark-${basis}`}
                style={{ left: CENTER[basis] - TILE / 2, top: TILE_TOP, width: TILE }}
                className="absolute flex flex-col items-center"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] text-[color:var(--color-text-secondary)]">
                  <Icon size={24} strokeWidth={1.5} aria-hidden />
                </div>
                <span style={{ top: NAME_TOP - TILE_TOP }} className="absolute whitespace-nowrap text-body text-[color:var(--color-text-secondary)]">
                  {name(basis)}
                </span>
              </div>
            );
          })}
          {pairs.map(countAt)}
          {counts.paper > 0 ? (
            <button
              type="button"
              data-testid="organization-figure-paper"
              data-count={counts.paper}
              aria-pressed={paperPressed}
              onClick={() => onSelect('paper')}
              style={{ left: CENTER.written, top: NAME_TOP + 34 }}
              className={controlClass({
                shape: 'pill',
                size: 'sm',
                active: paperPressed,
                className: cn('absolute -translate-x-1/2 gap-1.5 whitespace-nowrap', FOCUS_RING, paperPressed ? PRESSED_COUNT : 'bg-[color:var(--color-canvas)] hover:bg-[color:var(--color-overlay-2)]'),
              })}
            >
              <span>{t('paperOutOfDate')}</span>
              <span className="font-[var(--font-weight-strong)] tabular-nums">{counts.paper}</span>
            </button>
          ) : null}
          {running ? (
            <div data-testid="organization-drawing-working" style={{ left: CENTER.said - 90, top: HEIGHT - 12, width: 180 }} className="absolute">
              <WorkProgress phase="running" done={0} total={null} label={t('turnRunning')} />
            </div>
          ) : null}
        </div>
      </figure>
      <div className="grid min-w-0 grid-cols-3 gap-2 @[60rem]/organization:grid-cols-1 @[60rem]/organization:self-center @[72rem]/organization:grid-cols-3 @[72rem]/organization:gap-3">
        {figure('secondhand')}
        {figure('notKnown')}
        {figure('pastDue')}
      </div>
    </div>
  );
}
