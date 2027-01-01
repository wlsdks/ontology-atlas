import type { ListItem } from "../list-items";
import type { LaneInk } from "./inks";
import { inkOf, type LaneFacts } from "./lanes";
import type { TreeRow, TreeSection } from "./rows";

/** Air between the grounds of two branches that stand one over the other. */
const APART = 2;

export interface BranchSpan {
  key: string;
  ink: LaneInk;
  top: number;
  height: number;
}

/** Of which branch a line of the tree is; `null` for the default branch's own and for the room between. */
function holderOf(item: ListItem, rows: readonly TreeRow[], sections: readonly TreeSection[]): string | null {
  if (item.kind === "held") return "mine";
  if (item.kind === "section" || item.kind === "day") return sections[item.at]?.of === "mine" ? "mine" : null;
  const row = item.kind === "row" ? rows[item.index] : undefined;
  if (row === undefined) return null;
  if (row.kind === "twig" || row.kind === "live") return row.key;
  if ((row.kind === "inner" || row.kind === "more") && row.under?.startsWith("branch ")) return row.under;
  return row.line === "mine" ? "mine" : null;
}

/** Where the ground of each branch lies under the drawn lines, one for every run of lines that are its own. A checked-out branch with no default branch beside it needs none. */
export function branchSpans(drawn: readonly { item: ListItem; top: number }[], rows: readonly TreeRow[], sections: readonly TreeSection[], facts: Pick<LaneFacts, "isTrunkMine" | "inks">): BranchSpan[] {
  const spans: BranchSpan[] = [];
  const isBesideTrunk = sections.some(({ of }) => of === "trunk");
  let before: string | null = null;
  for (const { item, top } of drawn) {
    const found = holderOf(item, rows, sections);
    const holder = found === "mine" && !isBesideTrunk ? null : found;
    const last = spans.at(-1);
    if (holder !== null && holder === before && last !== undefined) last.height = top + item.height - APART - last.top;
    else if (holder !== null) {
      const row = item.kind === "row" ? rows[item.index] : undefined;
      spans.push({ key: `${holder} ${item.key}`, ink: holder === "mine" || row === undefined ? "mine" : inkOf(row, facts), top: top + APART, height: item.height - 2 * APART });
    }
    before = holder;
  }
  return spans;
}
