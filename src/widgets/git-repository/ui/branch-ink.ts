import type { LaneInk } from "../lib/tree/inks";

/** The one colour of a branch: of its line, its name in History and its mark in the sidebar. */
export const BRANCH_INK: Readonly<Record<LaneInk, string>> = {
  mine: "text-[color:var(--color-indigo-accent)]",
  trunk: "text-[color:var(--color-text-secondary)]",
  1: "text-[color:var(--git-branch-1)]",
  2: "text-[color:var(--git-branch-2)]",
  3: "text-[color:var(--git-branch-3)]",
  4: "text-[color:var(--git-branch-4)]",
  5: "text-[color:var(--git-branch-5)]",
};
