import type { BranchTwig } from "@/shared/contract/git-history";

import type { TreeRead } from "./rows";

/** `read` without the twigs whose work the default branch has as commits of its own: the tree is of what is still open. */
export function withoutLanded(read: TreeRead, landedAs: Readonly<Record<string, string>>): TreeRead {
  const isOpen = ({ names }: BranchTwig) => !names.every((name) => landedAs[name] !== undefined);
  const { places } = read.tree;
  if (places.every(({ twigs, folded }) => twigs.every(isOpen) && folded.every(isOpen))) return read;
  const open = places.map((place) => ({ ...place, twigs: place.twigs.filter(isOpen), folded: place.folded.filter(isOpen) }));
  return { ...read, tree: { ...read.tree, places: open.filter(({ twigs, folded }) => twigs.length + folded.length > 0) } };
}
