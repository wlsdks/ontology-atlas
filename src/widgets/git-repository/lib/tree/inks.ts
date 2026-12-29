import type { BranchTwig, DrawnTree } from "@/shared/contract/git-history";

import type { AgentState } from "../agents-on-branches";
import type { TreeRead } from "./rows";

/** `--git-branch-1` to `-5`. A sixth comes too near another for a colour-blind reader. */
export const BRANCH_HUES = [1, 2, 3, 4, 5] as const;
export type BranchHue = (typeof BRANCH_HUES)[number];

/** The checked-out branch's line, the default branch's, or the hue of any other. */
export type LaneInk = "mine" | "trunk" | BranchHue;

/** Spreads names over the hues, the same way each time. */
function startOf(name: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < name.length; at += 1) hash = Math.imul(hash ^ name.charCodeAt(at), 0x01000193) >>> 0;
  return hash % BRANCH_HUES.length;
}

/** The hue whose nearest use among `row` is furthest from `at`, one nobody has first; of equals the one the name leads to. */
function freest(row: readonly (BranchHue | undefined)[], at: number, name: string): BranchHue {
  const apart = (hue: BranchHue) => Math.min(...row.map((other, place) => (other === hue ? Math.abs(place - at) : Infinity)));
  const start = startOf(name);
  const inTurn = BRANCH_HUES.map((_, step) => BRANCH_HUES[(start + step) % BRANCH_HUES.length]!);
  return inTurn.reduce((best, hue) => (apart(hue) > apart(best) ? hue : best));
}

const twigsOf = (tree: DrawnTree): BranchTwig[] => tree.places.flatMap(({ twigs, folded }) => [...twigs, ...folded].sort((a, b) => ((a.names[0] ?? "") < (b.names[0] ?? "") ? -1 : 1)));

/**
 * The hue of each branch with a line of its own, by its names. What `before` says of a branch stands, so that no
 * branch changes its hue under the person's eyes, nor one that was gone for a while. The oldest start chooses
 * first: a new branch mostly leaves from the newest commit, and moves nobody's hue after a restart either.
 */
export function branchHues(tree: DrawnTree, before: ReadonlyMap<string, BranchHue> = new Map()): ReadonlyMap<string, BranchHue> {
  const twigs = twigsOf(tree).reverse();
  const row = twigs.map(({ names }) => names.map((name) => before.get(name)).find((hue) => hue !== undefined));
  const hues = new Map(before);
  for (const [at, { names }] of twigs.entries()) {
    const hue = (row[at] ??= freest(row, at, names[0] ?? ""));
    for (const name of names) hues.set(name, hue);
  }
  return hues;
}

/** Something goes on there: an agent works or waits, or files change. One that is only open changes nothing soon. */
export const isLive = (state: AgentState | undefined): boolean => state !== undefined && state !== "open";

/** A branch without a commit of its own where an agent works, over the drawn commit of a line that it stands on. */
export interface LiveBranch {
  name: string;
  on: string;
}

export function liveBranches({ tree, older, lines }: TreeRead, agents: ReadonlyMap<string, AgentState>): LiveBranch[] {
  const { mine, trunk } = tree;
  const drawn = new Set([...(mine?.rows ?? []), ...(trunk?.rows ?? []), ...[...older, ...(lines.get("")?.commits ?? [])].map(({ hash }) => hash)]);
  const isLine = (name: string) => name === mine?.checkedOut || name === trunk?.name;
  const at = [
    ...(mine?.names ?? []).map((name) => ({ name, on: mine!.hash })),
    ...(trunk?.names ?? []).map((name) => ({ name, on: trunk!.hash })),
    ...tree.inside.flatMap(({ names, hash, by }) => names.map((name) => ({ name, on: by ?? hash }))),
  ];
  const seen = new Set<string>();
  return at.filter(({ name, on }) => drawn.has(on) && !isLine(name) && isLive(agents.get(name)) && !seen.has(name) && seen.add(name));
}

/** What each branch is drawn in, by its name: those with a line and those in `live`. Any other has no ink. */
export function branchInks(tree: DrawnTree, hues: ReadonlyMap<string, BranchHue>, live: readonly LiveBranch[]): ReadonlyMap<string, LaneInk> {
  const inks = new Map<string, LaneInk>();
  if (tree.trunk?.name) inks.set(tree.trunk.name, "trunk");
  if (tree.mine?.checkedOut) inks.set(tree.mine.checkedOut, "mine");
  const used: BranchHue[] = [];
  for (const { names } of twigsOf(tree)) {
    const hue = names.map((name) => hues.get(name)).find((each) => each !== undefined);
    if (hue === undefined) continue;
    used.push(hue);
    for (const name of names) if (!inks.has(name)) inks.set(name, hue);
  }
  // They stand over the newest commits, ahead of the branches there.
  for (const { name } of live) {
    const hue = hues.get(name) ?? freest([undefined, ...used], 0, name);
    used.unshift(hue);
    if (!inks.has(name)) inks.set(name, hue);
  }
  return inks;
}
