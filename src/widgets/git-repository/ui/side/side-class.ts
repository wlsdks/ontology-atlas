import type { SideLevel } from "../../lib/side-rows";

/** Every ground, ink and measure of the sidebar, in this one place. Its names start at `--git-name`, where the title bar's folder does. */

export const INK = {
  strong: "text-[color:var(--color-text-primary)]",
  plain: "text-[color:var(--color-text-secondary)]",
  quiet: "text-[color:var(--color-text-tertiary)]",
  waiting: "text-[color:var(--color-status-warning)]",
} as const;

/** `--side-inset` is where every line's ground starts, and the field and the cards with it. */
export const SIDE_INSET = "[--side-inset:0.5rem]" as const;
/** The branches, between two lines as long as its rows. It gives up its room before the foot does, down to its least height. */
export const WELL = "relative flex-[0_1000_auto] pt-3 pb-2.5 before:absolute before:top-0 before:right-2.5 before:left-(--side-inset) before:h-px before:bg-[color:var(--color-divider)] after:absolute after:right-2.5 after:bottom-0 after:left-(--side-inset) after:h-px after:bg-[color:var(--color-divider)]" as const;

/** Before a name: a mark of 14 starts 28 before the names, and one of 16 has the same middle. */
export const MARK_SEAT = "absolute left-[calc(var(--git-name)-var(--side-inset)-1.8125rem)] flex w-4 items-center justify-center";
const NAME_EDGE = "pl-[calc(var(--git-name)-var(--side-inset))]";
/** What a remote holds stands a step in. */
export const NAME_STEP: Readonly<Record<SideLevel, string>> = { 0: "", 1: "", 2: "pl-[calc(var(--git-name)-var(--side-inset)+0.5rem)]" };

export const LINE = `relative ml-(--side-inset) h-full min-h-0 w-auto min-w-0 flex-1 gap-0 py-0 text-body whitespace-nowrap ${NAME_EDGE}`;
/** The open line is a whole box, and ends where the others do. */
export const LINE_OPEN = "mr-2.5 rounded-card bg-[color:var(--color-raised)] pr-2.5 font-[var(--font-weight-emphasis)]";
/** The two together end every line's words at one edge, 20 from the list. */
export const LINE_REST = "mr-2.5 rounded-card pr-2.5 hover:bg-[color:var(--color-overlay-1)] in-data-menu-open:bg-[color:var(--color-overlay-1)]";
export const LINE_CARD = "mr-2.5 rounded-card bg-[color:var(--color-elevated)] pr-2.5 shadow-lit hover:bg-[color:var(--color-raised)] in-data-menu-open:bg-[color:var(--color-raised)]";
export const LINE_STILL = "mr-2.5 rounded-card pr-2.5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]";

/** A group's head of 32, with the room over it, starts where the title of the branches does. */
export const GROUP_EDGE = "pl-[calc(var(--git-name)-var(--side-inset)-1.75rem)]";

/** What stands beside a name, at the size of a fact. */
export const BESIDE = "shrink-0 pl-2 text-label font-normal tabular-nums";
