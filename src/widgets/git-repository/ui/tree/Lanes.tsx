import { useId, useLayoutEffect, useRef } from "react";

import { cn } from "@/shared/lib/cn";
import { MOTION } from "@/shared/motion/tokens";

import { LANE_MIDDLE, LANE_STEP, RING_RADIUS, strokesBetween, type LaneMark, type Stroke } from "../../lib/tree/lanes";
import { COMMIT_HEIGHT } from "../../lib/list-items";
import { BRANCH_INK } from "../branch-ink";
import { CheckGlyph } from "../github/CheckGlyph";
import { useStateOnLine } from "../github/use-commit-marks";
import { AFTER_TIME } from "../row-place";
import { TIMING } from "../side/use-fold-motion";
import type { LandedHook } from "./use-landing-motion";

const DOT_RADIUS = 3.5;
/** Of half a line's end. */
const TICK = 5;
/** A state that stands on a line, and how far around it the line gives way. */
const STATE_SIZE = 15;
const STATE_RADIUS = 9.5;

function pathOf(stroke: Stroke): string {
  if (stroke.kind === "line") return `M${stroke.x} ${stroke.from}V${stroke.to}`;
  if (stroke.kind === "tick") return `M${stroke.x - TICK} ${stroke.from}h${2 * TICK}`;
  // Steep at the commit it hangs on, so that it is over on the other line before the next commit's state.
  const [near, far] = stroke.toX < stroke.x ? [7 / 8, 1 / 4] : [3 / 4, 1 / 8];
  const at = (part: number) => stroke.from + part * (stroke.to - stroke.from);
  return `M${stroke.x} ${stroke.from}C${stroke.x} ${at(near)} ${stroke.toX} ${at(far)} ${stroke.toX} ${stroke.to}`;
}

export interface DrawnMark extends LaneMark {
  key: React.Key;
  hash: string;
  middle: number;
}

/** The lines beside the commits, between `from` and `to` of the list, `count` lanes wide, and on them what CI said of each commit. A picture of what the rows say. */
export function Lanes({ count, strokes, marks, from, to, hook = null, onHookGone }: { count: number; strokes: readonly Stroke[]; marks: readonly DrawnMark[]; from: number; to: number; /** Stands for a moment after a merge. */ hook?: LandedHook | null; onHookGone?: () => void }) {
  const clear = useId();
  const stateOnLine = useStateOnLine();
  if (to <= from) return null;
  const width = count * LANE_STEP;
  const states = marks.flatMap((mark) => {
    const state = stateOnLine(mark.hash);
    return state === null ? [] : [{ ...mark, state }];
  });
  const stated = new Set(states.map(({ key }) => key));
  const gaps = [...states.map((mark) => ({ ...mark, radius: STATE_RADIUS })), ...marks.flatMap((mark) => (mark.isRing && !stated.has(mark.key) ? [{ ...mark, radius: RING_RADIUS }] : []))];
  return (
    <li aria-hidden role="presentation" data-testid="git-lanes" className={cn("pointer-events-none absolute transition-none in-[[data-merge-drag]]:opacity-45", AFTER_TIME)} style={{ top: from }}>
      <svg width={width} height={to - from} viewBox={`0 ${from} ${width} ${to - from}`} className="block overflow-visible">
        {/* Cut out of the lines and not laid over them, so that a state and a ring stand on whatever ground their row has. */}
        {gaps.length === 0 ? null : (
          <mask id={clear} maskUnits="userSpaceOnUse" x={0} y={from} width={width} height={to - from}>
            <rect x={0} y={from} width={width} height={to - from} fill="white" />
            {gaps.map(({ key, middle, x, radius }) => <circle key={key} data-from={middle} cx={x} cy={middle} r={radius} fill="black" />)}
          </mask>
        )}
        <g mask={gaps.length === 0 ? undefined : `url(#${clear})`}>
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
        </g>
        {marks.map(({ key, middle, x, ink, isRing }) =>
          stated.has(key) ? null : isRing ? (
            <circle key={key} data-lane-mark="ring" data-lane={ink} data-from={middle} cx={x} cy={middle} r={RING_RADIUS} className={cn("fill-none stroke-current stroke-2 forced-colors:stroke-[CanvasText]", BRANCH_INK[ink])} />
          ) : (
            <circle key={key} data-lane-mark={ink} data-from={middle} cx={x} cy={middle} r={DOT_RADIUS} className={cn("fill-current forced-colors:fill-[CanvasText]", BRANCH_INK[ink])} />
          ),
        )}
        {states.map(({ key, middle, x, state }) => (
          <g key={key} data-lane-mark="state" data-state={state} data-from={middle}>
            <CheckGlyph state={state} size={STATE_SIZE} x={x - STATE_SIZE / 2} y={middle - STATE_SIZE / 2} className="stroke-[2.2]" />
          </g>
        ))}
        {hook === null || onHookGone === undefined ? null : <g transform={`translate(${LANE_MIDDLE} 0)`}><Hook {...hook} onGone={onHookGone} /></g>}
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
      <path d={pathOf({ kind: "turn", ink, isDotted: false, x: 0, toX: LANE_STEP, from: middle + 2, to: middle + COMMIT_HEIGHT - RING_RADIUS })} vectorEffect="non-scaling-stroke" className="fill-none stroke-current stroke-2" />
      <circle cx={LANE_STEP} cy={middle + COMMIT_HEIGHT} r={RING_RADIUS} className="fill-[color:var(--color-elevated)] stroke-current stroke-2" />
    </g>
  );
}
