import type { ComponentPropsWithRef } from 'react';

import { cn } from '@/shared/lib/cn';

/** The kind marks are drawn in inks made for the sheet, so on a lighter ground all four take the brightest. */
const BRIGHT_MARKS = cn(
  '[--map-node-stroke-domain:var(--map-node-stroke-project)]',
  '[--map-node-stroke-capability:var(--map-node-stroke-project)]',
  '[--map-node-stroke-element:var(--map-node-stroke-project)]',
  '[--map-node-hole-fill:var(--map-node-stroke-project)]',
);

const GROUND = {
  raised: cn('bg-[color:var(--color-elevated)]', BRIGHT_MARKS),
  terminal: 'bg-(--terminal-ground)',
  /** Holds cards, each a step over it. */
  computer: cn('bg-(--computer-work)', BRIGHT_MARKS),
} as const;

const TOP = {
  /** None where the title bar has put a row of its own under itself (`PageHeaderBar`). */
  sheet: 'mt-(--area-top,var(--area-inset))',
  /** Under a bar as wide as the page, which takes the place of the space over the area. */
  bar: 'mt-0',
} as const;

/** What stands on one side: the sheet's edge; a pane that ends a gap before the area; or one that folds away on a narrow page, `foldWide` where the list needs more room. */
type Side = 'sheet' | 'pane' | 'fold' | 'foldWide';
const LEFT: Record<Side, string> = { sheet: 'ml-(--area-gap)', pane: 'ml-0', fold: 'ml-0 @max-fold/page:ml-(--area-gap)', foldWide: 'ml-0 @max-wide/page:ml-(--area-gap)' };
const RIGHT: Record<Side, string> = { sheet: 'mr-(--area-gap)', pane: 'mr-0', fold: 'mr-0 @max-fold/page:mr-(--area-gap)', foldWide: 'mr-0 @max-wide/page:mr-(--area-gap)' };

interface AreaPlace {
  top?: keyof typeof TOP;
  left: Side;
  right: Side;
  ground?: keyof typeof GROUND;
}

/**
 * The one box of what is opened or works by itself, on the sheet (`docs/DESIGN-SYSTEM.md`, "Areas of a
 * screen"). It has no line and no shadow: the gap parts it from its neighbour. What it holds scrolls inside it.
 */
export function areaClass({ top = 'sheet', left, right, ground = 'raised' }: AreaPlace): string {
  return cn('mb-(--area-inset) flex min-h-0 min-w-0 flex-col overflow-hidden rounded-panel', TOP[top], LEFT[left], RIGHT[right], GROUND[ground]);
}

/**
 * A row of the list beside an area, in a container without right padding. The open one is a whole box in its
 * own column and ends, as every other does, before what it opened.
 */
export function areaRowClass(isOpen: boolean): string {
  return cn('w-[calc(100%-0.625rem)] rounded-card', isOpen && cn('bg-[color:var(--color-raised)]', BRIGHT_MARKS));
}

type AreaProps = AreaPlace & { as?: 'div' | 'aside' } & ComponentPropsWithRef<'div'>;

export function Area({ as: Tag = 'div', top, left, right, ground, className, ...rest }: AreaProps) {
  return <Tag data-area="" className={cn(areaClass({ top, left, right, ground }), className)} {...rest} />;
}
