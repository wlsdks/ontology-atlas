import { createContext, use } from 'react';

import { cn } from '@/shared/lib/cn';

import { PICTURE, wireOf, type PlacedLine, type PlacedPicture } from '../../model/relations/picture-places';

export interface WireLook {
  key: string;
  place: PlacedLine;
  isChosen: boolean;
  isDim: boolean;
}

const LINE = 'fill-none stroke-[color:var(--color-status-warning)] transition-[stroke-width]';
/** The ground around a line, so that of two that cross the upper one is seen to go over. */
const EDGE = 'fill-none stroke-[color:var(--color-elevated)] transition-[stroke-width]';
/** How far a filled head reaches to either side, for its length. */
const headOf = (size: number, tip: number, y: number) => `M${tip} ${y}l${-size} ${-size / 2}v${size}Z`;

/** What is painted first lies lowest: the dim ones, then the fifth to the first, then the chosen one. */
const byHeight = (one: WireLook & { at: number }, other: WireLook & { at: number }) => Number(other.isDim) - Number(one.isDim) || Number(one.isChosen) - Number(other.isChosen) || other.at - one.at;

/** The line the pointer is on. It moves often, and in the picture only the wires show it. */
export const PointedLine = createContext<string | null>(null);

/** The lines between the two columns. */
export function Wires({ lines, weaker, gutter, height }: { lines: readonly WireLook[]; weaker: PlacedPicture['weaker']; gutter: number; height: number }) {
  const pointed = use(PointedLine);
  const tip = gutter - PICTURE.arrowGap;
  return (
    <svg width={gutter} height={height} className="absolute inset-0 overflow-visible">
      {lines.map((line, at) => ({ ...line, at })).toSorted(byHeight).map(({ key, place, isChosen, isDim }) => {
        const path = wireOf(place, gutter, true);
        return (
          <g key={key} data-line={key} className={cn('cursor-pointer transition-opacity', isDim && 'opacity-50')}>
            <path d={path} strokeWidth={isChosen ? 7 : 6} className={EDGE} />
            <path data-wire d={path} strokeWidth={isChosen || key === pointed ? 3 : 2} className={LINE} />
            <path d={headOf(isChosen ? PICTURE.arrowChosen : PICTURE.arrow, tip, place.y2)} className="fill-[color:var(--color-status-warning)]" />
            <path d={wireOf(place, gutter, false)} strokeWidth={16} pointerEvents="stroke" className="fill-none stroke-transparent" />
          </g>
        );
      })}
      {weaker ? (
        <g data-wire-weaker>
          <path d={wireOf(weaker, gutter, false)} strokeWidth={7} className={EDGE} />
          <path data-wire d={wireOf(weaker, gutter, false)} strokeWidth={3} className={LINE} />
          <path d={`M${tip - 10} ${weaker.y2 - 5}l9 5l-9 5`} strokeWidth={2} strokeLinejoin="miter" className={LINE} />
        </g>
      ) : null}
    </svg>
  );
}
