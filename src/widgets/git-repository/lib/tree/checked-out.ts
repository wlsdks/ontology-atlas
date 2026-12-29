import type { DrawnTree, GitPastCommit } from "@/shared/contract/git-history";

import { isTrunkMine } from "./rows";

/** The commits of what is checked out, newest first, as far as the tree shows them. */
export function checkedOutCommits(tree: DrawnTree): GitPastCommit[] {
  const { mine, trunk } = tree;
  const own = mine?.rows ?? [];
  const shared = trunk?.rows ?? [];
  const from = mine === null || isTrunkMine(tree) ? 0 : shared.indexOf(own.length > 0 ? (mine.meets ?? "") : mine.hash);
  return [...own, ...(from === -1 ? [] : shared.slice(from))].flatMap((hash) => tree.commits[hash] ?? []);
}

/** The commit made here last, where the keyboard enters the tree. */
export const newestInTree = (tree: DrawnTree): string | null => checkedOutCommits(tree)[0]?.hash ?? tree.mine?.hash ?? null;

/**
 * Whether the checked-out branch had `hash` in `before` and no longer has it, as after an amend. Not told of one that may only
 * have come under newer commits or into the default branch.
 */
export function hasLeftTree(hash: string, before: DrawnTree, now: DrawnTree): boolean {
  const own = isTrunkMine(before) ? (before.trunk?.rows ?? []) : (before.mine?.rows ?? []);
  const at = own.indexOf(hash);
  if (at === -1) return false;
  const standing = new Set([...(now.mine?.rows ?? []), ...(now.trunk?.rows ?? [])]);
  if (standing.has(hash)) return false;
  const isAllShown = now.mine !== null && now.mine.below.rows === 0 && now.mine.meets !== null && now.mine.meets === before.mine?.meets;
  return isAllShown || own.slice(at + 1).some((older) => standing.has(older));
}

/** The branch that holds every commit of `name`; `null` where none does or it is not known. */
export const holderOf = (tree: DrawnTree | null, name: string): string | null => tree?.inside.find(({ names }) => names.includes(name))?.holder ?? null;
