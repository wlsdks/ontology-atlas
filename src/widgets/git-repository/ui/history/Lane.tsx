import { cn } from "@/shared/lib/cn";

import type { ListItem } from "../../lib/list-items";

/** From the middle of the first commit to the cut's tick; `hasTick` once the cut is among what is read. */
export interface LaneSpan {
  from: number;
  to: number;
  hasTick: boolean;
}

/** Where the lane beside a branch's own commits stands: the first `ownRows` rows. `null` where it has none. */
export function laneOf(items: readonly ListItem[], ownRows: number): LaneSpan | null {
  if (ownRows === 0) return null;
  let top = 0;
  let from: number | null = null;
  for (const item of items) {
    if (item.kind === "row") from ??= top + item.height / 2;
    if (item.kind === "cut") return from === null ? null : { from, to: top + item.height / 2, hasTick: true };
    top += item.height;
  }
  return from === null ? null : { from, to: top, hasTick: false };
}

/** Its middle stands on the edge that the words over the list start on. */
const INK = "bg-[color:var(--color-text-tertiary)]";

/** The line beside what the default branch does not hold yet, a dot for each commit made on the branch and a tick where it ends. */
export function Lane({ lane, dots }: { lane: LaneSpan; dots: readonly { key: React.Key; middle: number; isOpen: boolean }[] }) {
  return (
    <li aria-hidden role="presentation" data-testid="git-lane" className="pointer-events-none absolute top-0 left-0 transition-none">
      <span className={cn("absolute -left-[0.75px] w-[1.5px]", INK)} style={{ top: lane.from, height: lane.to - lane.from }} />
      {lane.hasTick ? <span data-lane-tick="" className={cn("absolute -left-[5px] h-[1.5px] w-[10px] -translate-y-1/2", INK)} style={{ top: lane.to }} /> : null}
      {dots.map(({ key, middle, isOpen }) => (
        <span key={key} data-lane-dot="" className={cn("absolute -left-[3px] size-1.5 -translate-y-1/2 rounded-full", isOpen ? "bg-[color:var(--color-text-primary)]" : INK)} style={{ top: middle }} />
      ))}
    </li>
  );
}
