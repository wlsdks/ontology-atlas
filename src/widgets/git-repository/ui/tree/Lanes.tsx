import { useLayoutEffect, useRef } from "react";

import { cn } from "@/shared/lib/cn";
import { MOTION } from "@/shared/motion/tokens";

import { LANE_STEP, RING_RADIUS, strokesBetween, type LaneMark, type Stroke } from "../../lib/tree/lanes";
import { ROW_HEIGHT } from "../../lib/list-items";
import { BRANCH_INK } from "../branch-ink";
import { TIMING } from "../side/use-fold-motion";
import type { LandedHook } from "./use-landing-motion";

const DOT_RADIUS = 3.5;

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
export function Lanes({ strokes, marks, from, to, hook, onHookGone }: { strokes: readonly Stroke[]; marks: readonly DrawnMark[]; from: number; to: number; /** Stands for a moment after a merge. */ hook: LandedHook | null; onHookGone: () => void }) {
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
              data-from={stroke.from}
              data-to={stroke.kind === "line" ? stroke.to : undefined}
              className={cn("fill-none stroke-current stroke-2 [stroke-linecap:round] forced-colors:stroke-[CanvasText]", BRANCH_INK[stroke.ink])}
            />
          ))}
        {marks.map(({ key, middle, x, ink, isRing }) =>
          isRing ? (
            <circle key={key} data-lane-mark="ring" data-lane={ink} data-from={middle} cx={x} cy={middle} r={RING_RADIUS} className={cn("fill-none stroke-current stroke-2 forced-colors:stroke-[CanvasText]", BRANCH_INK[ink])} />
          ) : (
            <circle key={key} data-lane-mark={ink} data-from={middle} cx={x} cy={middle} r={DOT_RADIUS} className={cn("fill-current forced-colors:fill-[CanvasText]", BRANCH_INK[ink])} />
          ),
        )}
        {hook === null ? null : <Hook {...hook} onGone={onHookGone} />}
      </svg>
    </li>
  );
}

/** What the branch hung on as it came in: it goes down with the rows, then draws itself into the line. */
function Hook({ middle, by, ink, onGone }: LandedHook & { onGone: () => void }) {
  const root = useRef<SVGGElement>(null);
  useLayoutEffect(() => {
    const [line, ring] = root.current?.children ?? [];
    if (!root.current?.animate || !line || !ring) return onGone();
    const slide = TIMING(MOTION.settle);
    const draw = { ...TIMING(MOTION.base), delay: MOTION.settle.duration * 1_000, fill: "forwards" as const };
    root.current.animate([{ transform: `translate(0px, ${by}px)` }, { transform: "translate(0px, 0px)" }], slide);
    line.animate([{ transform: "scale(1, 1)" }, { transform: "scale(0, 1)" }], draw);
    ring.animate([{ transform: "translate(0px, 0px)" }, { transform: `translate(${-LANE_STEP}px, 0px)` }], draw);
    root.current.animate([{ opacity: 1 }, { opacity: 0 }], draw).onfinish = onGone;
    return undefined;
  }, [by, onGone]);
  return (
    <g ref={root} data-testid="git-landed-hook" className={BRANCH_INK[ink]}>
      <path d={pathOf({ kind: "turn", ink, isDotted: false, x: 0, toX: LANE_STEP, from: middle + 2, to: middle + ROW_HEIGHT - RING_RADIUS })} vectorEffect="non-scaling-stroke" className="fill-none stroke-current stroke-2" />
      <circle cx={LANE_STEP} cy={middle + ROW_HEIGHT} r={RING_RADIUS} className="fill-[color:var(--git-list-ground)] stroke-current stroke-2" />
    </g>
  );
}
