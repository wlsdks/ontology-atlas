import type { ComponentPropsWithRef, ReactNode, Ref } from 'react';

import { cn } from '@/shared/lib/cn';

const GROUND = {
  /** The kind marks are drawn in inks made for the sheet, so on this lighter ground all four take the brightest. */
  raised: cn(
    'bg-[color:var(--color-elevated)]',
    '[--map-node-stroke-domain:var(--map-node-stroke-project)]',
    '[--map-node-stroke-capability:var(--map-node-stroke-project)]',
    '[--map-node-stroke-element:var(--map-node-stroke-project)]',
    '[--map-node-hole-fill:var(--map-node-stroke-project)]',
  ),
  terminal: 'bg-(--terminal-ground)',
} as const;

const TOP = {
  /** None where the title bar has put a row of its own under itself (`PageHeaderBar`). */
  sheet: 'mt-(--area-top,var(--area-inset))',
  /** Under a bar as wide as the page, which takes the place of the space over the area. */
  bar: 'mt-0',
} as const;

/** What stands on one side: the sheet's edge; a pane that ends a gap before the area; or one that folds away on a narrow page. */
type Side = 'sheet' | 'pane' | 'fold';
const LEFT: Record<Side, string> = { sheet: 'ml-(--area-gap)', pane: 'ml-0', fold: 'ml-0 @max-fold/page:ml-(--area-gap)' };
const RIGHT: Record<Side, string> = { sheet: 'mr-(--area-gap)', pane: 'mr-0', fold: 'mr-0 @max-fold/page:mr-(--area-gap)' };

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

type AreaProps = AreaPlace & { as?: 'div' | 'aside' | 'main'; children: ReactNode; ref?: Ref<HTMLElement> } & Omit<ComponentPropsWithRef<'div'>, 'ref'>;

export function Area({ as: Tag = 'div', top, left, right, ground, className, ref, ...rest }: AreaProps) {
  // `as` cannot narrow to one element type; all three are `HTMLElement`.
  return <Tag ref={ref as Ref<HTMLDivElement>} data-area="" className={cn(areaClass({ top, left, right, ground }), className)} {...rest} />;
}
