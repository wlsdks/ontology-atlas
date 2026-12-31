import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { ABILITY_IDS, FIRST_DISTANCE, type Ability, type AbilityId } from '../model/abilities';

const WIDTH = 520;
const HEIGHT = 340;
const MIDDLE = { x: WIDTH / 2, y: 168 };
const RIM = 112;
/** Between a corner of the rim and its name. */
const NAME_GAP = 18;
const LINE = 19;
const POINT = 4;
const POINTED_AT = 18;

/** A corner of the shape, the first at its top and the rest clockwise, `distance` from the middle. */
function corner(index: number, count: number, distance: number) {
  const angle = (index * 2 * Math.PI) / count;
  return { x: MIDDLE.x + RIM * distance * Math.sin(angle), y: MIDDLE.y - RIM * distance * Math.cos(angle) };
}

const outline = (distances: readonly number[]) =>
  distances
    .map((distance, index) => corner(index, distances.length, distance))
    .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');

const RIM_LINE = 'fill-none stroke-[color:var(--color-border-strong)]';

/** The shape's rim alone, while the year is read. */
export function StillShape() {
  return (
    <svg aria-hidden viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mx-auto block w-full max-w-[520px]">
      <polygon points={outline(ABILITY_IDS.map(() => 1))} className={RIM_LINE} />
    </svg>
  );
}

function namePlace(index: number, count: number) {
  const { x, y } = corner(index, count, 1);
  const side = Math.sign(Math.round(x - MIDDLE.x));
  const height = Math.sign(Math.round(y - MIDDLE.y));
  if (side === 0) return { x, y: y + (height < 0 ? -NAME_GAP - LINE + 5 : NAME_GAP + 10), anchor: 'middle' } as const;
  return { x: x + side * NAME_GAP, y: y + (height > 0 ? 5 : -4), anchor: side > 0 ? 'start' : 'end' } as const;
}

/**
 * Each ability a corner, its first record dotted and its best on the line. It has as many corners as there are
 * abilities to tell. The rows beside it say the same in words, so a reader is not told twice.
 */
export function AbilityShape({ abilities, marked, onMark, timesOf, isArriving }: { abilities: readonly Ability[]; marked: AbilityId | null; onMark: (id: AbilityId | null) => void; timesOf: (ability: Ability) => string; isArriving: boolean }) {
  const part = isArriving && 'motion-year-part';
  const t = useTranslations('myConstellation.abilities');
  const count = abilities.length;
  return (
    <svg aria-hidden data-testid="ability-shape" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="mx-auto block w-full max-w-[520px]">
      <polygon points={outline(abilities.map(() => 1))} className={RIM_LINE} />
      <polygon points={outline(abilities.map(() => FIRST_DISTANCE))} strokeDasharray="3 4" className={cn('fill-none stroke-[color:var(--color-text-quaternary)]', part)} />
      <polygon points={outline(abilities.map(({ distance }) => distance))} strokeLinejoin="round" strokeWidth={1.75} style={{ transformOrigin: `${MIDDLE.x}px ${MIDDLE.y}px` }} className={cn('fill-[color:var(--color-growth-line)] stroke-[color:var(--color-growth-line)] [fill-opacity:.16]', isArriving && 'motion-year-shape')} />
      {abilities.map((ability, index) => {
        const point = corner(index, count, ability.distance);
        const name = namePlace(index, count);
        const isMarked = marked === ability.id;
        return (
          <g key={ability.id} data-ability={ability.id} data-marked={isMarked || undefined} onPointerEnter={() => onMark(ability.id)} onPointerLeave={() => onMark(null)} className={cn(part)}>
            <circle cx={point.x} cy={point.y} r={POINTED_AT} className="fill-transparent" />
            <circle cx={point.x} cy={point.y} r={POINTED_AT / 2} className={cn('fill-none stroke-[color:var(--color-growth-point)] transition-opacity', !isMarked && 'opacity-0')} />
            <circle cx={point.x} cy={point.y} r={POINT} className="fill-[color:var(--color-growth-point)]" />
            <text x={name.x} y={name.y} textAnchor={name.anchor} className="fill-[color:var(--color-text-primary)] text-body-lg font-[var(--font-weight-emphasis)]">
              {t(`${ability.id}.name`)}
            </text>
            <text x={name.x} y={name.y + LINE} textAnchor={name.anchor} className={cn('fill-[color:var(--color-text-tertiary)] text-body transition-opacity', !isMarked && 'opacity-0')}>
              {timesOf(ability)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
