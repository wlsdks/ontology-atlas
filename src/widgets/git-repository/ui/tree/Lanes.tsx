import { cn } from "@/shared/lib/cn";

import { RING_RADIUS, strokesBetween, type LaneInk, type LaneMark, type Stroke } from "../../lib/tree/lanes";

const STROKE: Record<LaneInk, string> = {
  mine: "stroke-[color:var(--color-indigo-accent)] stroke-2",
  /** On whole pixels of the screen: two of a plain one, three of one twice as fine, whose middle lies a quarter off. */
  quiet: "stroke-[color:var(--color-text-quaternary)] stroke-2 [@media(min-resolution:1.5dppx)]:translate-x-[0.25px] [@media(min-resolution:1.5dppx)]:stroke-[1.5]",
};
const MARK: Record<LaneInk, string> = {
  mine: "fill-[color:var(--color-indigo-accent)]",
  quiet: "fill-[color:var(--color-text-tertiary)]",
};
const DOT_RADIUS: Record<LaneInk, number> = { mine: 3.5, quiet: 3 };

function pathOf(stroke: Stroke): string {
  if (stroke.kind === "line") return `M${stroke.x} ${stroke.from}V${stroke.to}`;
  const half = (stroke.from + stroke.to) / 2;
  return `M${stroke.x} ${stroke.from}C${stroke.x} ${half} ${stroke.toX} ${half} ${stroke.toX} ${stroke.to}`;
}

export interface DrawnMark extends LaneMark {
  key: React.Key;
  middle: number;
}

/** The lines beside the commits, between `from` and `to` of the list. A picture of what the rows say. */
export function Lanes({ strokes, marks, from, to }: { strokes: readonly Stroke[]; marks: readonly DrawnMark[]; from: number; to: number }) {
  if (to <= from) return null;
  return (
    <li aria-hidden role="presentation" data-testid="git-lanes" className="pointer-events-none absolute left-0 transition-none in-[[data-merge-drag]]:opacity-45" style={{ top: from }}>
      <svg width="42" height={to - from} viewBox={`0 ${from} 42 ${to - from}`} className="block overflow-visible">
        {/* The checked-out branch's line lies over the one it meets. */}
        {strokesBetween(strokes, from, to)
          .sort((a, b) => Number(a.ink === "mine") - Number(b.ink === "mine"))
          .map((stroke) => (
            <path
              key={`${stroke.kind} ${stroke.x} ${stroke.from} ${stroke.isDotted}`}
              d={pathOf(stroke)}
              strokeDasharray={stroke.isDotted ? "0 5" : undefined}
              data-lane={stroke.ink}
              className={cn("fill-none [stroke-linecap:round] forced-colors:stroke-[CanvasText]", STROKE[stroke.ink])}
            />
          ))}
        {marks.map(({ key, middle, x, ink, isRing }) =>
          isRing ? (
            <circle key={key} data-lane-mark="ring" cx={x} cy={middle} r={RING_RADIUS} className="fill-none stroke-[color:var(--color-text-tertiary)] stroke-[1.5] forced-colors:stroke-[CanvasText]" />
          ) : (
            <circle key={key} data-lane-mark={ink} cx={x} cy={middle} r={DOT_RADIUS[ink]} className={cn("forced-colors:fill-[CanvasText]", MARK[ink])} />
          ),
        )}
      </svg>
    </li>
  );
}
