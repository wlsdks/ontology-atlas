import { cn } from '@/shared/lib/cn';

/**
 * The ground of the opened page, the lighter side of a list and its page. The kind marks are drawn
 * in inks made for the darker canvas, so on this ground all four take the brightest of them.
 */
export const PAGE_GROUND = cn(
  'bg-[color:var(--color-elevated)]',
  '[--map-node-stroke-domain:var(--map-node-stroke-project)]',
  '[--map-node-stroke-capability:var(--map-node-stroke-project)]',
  '[--map-node-stroke-element:var(--map-node-stroke-project)]',
  '[--map-node-hole-fill:var(--map-node-stroke-project)]',
);

/** How far a list's other rows end before the page. */
const ROW_GAP = 'w-[calc(100%-0.625rem)]';

/**
 * A row of a list beside its page, in a container without right padding: the open one takes the
 * page's ground and runs into it, so it neither lifts nor shrinks. `openPadding` is the row's own
 * right padding plus the gap, which keeps what stands at the row's end in line with the others.
 */
export function pageRowClass(isOpen: boolean, openPadding: 'pr-4.5' | 'pr-5' | 'pr-5.5' | 'pr-9.5' = 'pr-5'): string {
  return isOpen
    ? cn(PAGE_GROUND, 'rounded-l-card rounded-r-none', openPadding)
    : ROW_GAP;
}
