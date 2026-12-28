import type { SideLevel } from "../../lib/side-rows";

/** Every ground, ink and measure of the sidebar's lines, in this one place. */

export const INK = {
  strong: "text-[color:var(--color-text-primary)]",
  plain: "text-[color:var(--color-text-secondary)]",
  quiet: "text-[color:var(--color-text-tertiary)]",
  waiting: "text-[color:var(--color-status-warning)]",
} as const;

/** The mark before a name. The names of the places, the sections and what they hold start on one edge, the title bar's. */
export const MARK_SEAT: Readonly<Record<SideLevel, string>> = { 0: "w-7 pr-2.5", 1: "w-7 pr-2.5", 2: "w-9 pr-2.5" };

export const LINE = "pl-[calc(var(--git-edge)-1.75rem)] h-7 min-h-0 min-w-0 gap-0 py-0 text-body whitespace-nowrap";
/** The open line takes the ground of the list beside it and runs into it. */
export const LINE_OPEN = "rounded-l-card rounded-r-none bg-[color:var(--git-list-ground)] pr-5 font-[var(--font-weight-emphasis)]";
/** The two together end every line's words at one edge. */
export const LINE_REST = "mr-2.5 rounded-card pr-2.5 hover:bg-[color:var(--color-overlay-1)]";
export const LINE_STILL = "mr-2.5 rounded-card pr-2.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]";

/** What stands beside a name, at the size of a fact. */
export const BESIDE = "shrink-0 text-label font-normal tabular-nums";
/** The column at the right of the branches: the longest number fits, so a name keeps its width while they are counted. */
export const COUNT_SEAT = "min-w-8 pl-2 text-right";
