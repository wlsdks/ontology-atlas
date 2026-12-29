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

/**
 * A row of a list beside its page, in a container without right padding. Every row ends 10px before the
 * page. The open one is a whole box of the page's ground, the size of the pointed-at one; it neither lifts nor shrinks.
 */
export function pageRowClass(isOpen: boolean): string {
  return cn('w-[calc(100%-0.625rem)]', isOpen && PAGE_GROUND);
}
