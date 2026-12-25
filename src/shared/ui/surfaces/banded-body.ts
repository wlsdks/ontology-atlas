import { controlClass } from '@/shared/ui/control-class';

/*
 * One body cut across into bands: a name at the left, what it holds at the right, and one cell cut
 * to the page's own plane where something goes in. Each screen sets its own columns and heights.
 */
export const BAND_LEFT = 'flex min-w-0 flex-col items-start border-r border-[color:var(--color-divider)] pr-3 pl-5';
export const BAND_LINE = 'border-b border-[color:var(--color-divider)]';
/** The name of a part of the page. */
export const SECTION_WORD = 'text-body leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]';
/** A press under the name of its band. */
export const BAND_PRESS = controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong' });
export const BAND_CELL = 'bg-[color:var(--color-canvas)] ring-1 ring-inset ring-[color:var(--color-border-strong)]';
/** An act of the whole body, at the end of the strip over it. */
export const STRIP_PRESS = controlClass({ shape: 'segment', size: 'lg', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: 'min-h-8 flex-none gap-2 px-2.5 whitespace-nowrap' });
