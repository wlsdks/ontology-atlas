import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

import type { MergeAnswer } from "./merge-asked";

/** The two lanes, from the left of the rows they are drawn beside. */
const MINE_X = 10;
const THEIRS_X = 38;

const MINE = "text-[color:var(--color-indigo-accent)]";
const THEIRS = "text-[color:var(--color-text-quaternary)]";
const RING_INK: Record<MergeAnswer["kind"], string> = {
  looking: MINE,
  unknown: MINE,
  clean: MINE,
  undecided: MINE,
  clash: "text-[color:var(--color-status-warning)]",
  blocked: THEIRS,
};

/** A line that fills the box `className` gives it, in a unit square, so it follows a window that grows. */
function Curve({ d, dash, className }: { d: string; dash?: string; className: string }) {
  return (
    <div className={cn("absolute", THEIRS, className)}>
      <svg className="block size-full overflow-visible" viewBox="0 0 1 1" preserveAspectRatio="none" fill="none">
        <path d={d} vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth={3} strokeDasharray={dash} strokeLinecap={dash ? "round" : undefined} />
      </svg>
    </div>
  );
}

function Ring({ x, className, dash, children }: { x: number; className: string; dash?: string; children?: ReactNode }) {
  return (
    <svg width={18} height={18} viewBox="-9 -9 18 18" style={{ left: x - 9 }} className={cn("absolute", className)}>
      <circle r={7.5} fill="var(--color-elevated)" stroke="currentColor" strokeWidth={3} strokeDasharray={dash} strokeLinecap={dash ? "round" : undefined} />
      {children}
    </svg>
  );
}

/**
 * The merge as it would stand in History: my branch and, beside it, theirs, under the merge to be. It is
 * laid from its foot up, so that all but the merge itself stays where it is when the window grows.
 * `--merge-lanes-apart` is how far the middle of their branch's name stands over mine.
 * `isTheirsFromMine`: their branch left from mine; `null` while nobody has read it.
 */
export function MergeDrawing({ kind, isTheirsFromMine }: { kind: MergeAnswer["kind"]; isTheirsFromMine: boolean | null }) {
  const isOpen = kind === "looking" || kind === "unknown";
  return (
    <div aria-hidden data-testid="git-merge-drawing" className="pointer-events-none absolute inset-y-0 left-0 w-14">
      {isTheirsFromMine ? (
        <>
          <div className={cn("absolute bottom-[37px] left-[36.5px] h-[calc(var(--merge-lanes-apart)-7px)] w-[3px] bg-current", THEIRS)} />
          <svg width={56} height={42} fill="none" className={cn("absolute -bottom-1 left-0", THEIRS)}>
            <path d={`M${THEIRS_X} 0C${THEIRS_X} 20 ${MINE_X} 20 ${MINE_X} 42`} stroke="currentColor" strokeWidth={3} />
          </svg>
        </>
      ) : (
        <div className={cn("absolute -bottom-8.5 left-[36.5px] h-[calc(var(--merge-lanes-apart)+64px)] w-[3px] bg-[linear-gradient(currentColor_calc(100%-32px),transparent)]", THEIRS)} />
      )}
      <div className={cn("absolute -bottom-8.5 left-2 h-16 w-1 bg-linear-to-b from-current from-50% to-transparent", MINE)} />
      {kind === "blocked" ? null : (
        <div className={cn("absolute top-[30px] bottom-[45px] left-0 w-full", MINE)}>
          <svg className="block size-full overflow-visible">
            <line x1={MINE_X} x2={MINE_X} y1="100%" y2="0" stroke="currentColor" strokeWidth={4} strokeDasharray="0 10" strokeLinecap="round" />
          </svg>
        </div>
      )}
      {kind === "clean" || kind === "undecided" ? (
        <Curve d="M0 0C0 .5 1 .5 1 1" className="top-[23px] bottom-[calc(var(--merge-lanes-apart)+38px)] left-2.5 w-7" />
      ) : isOpen ? (
        <Curve d="M1 1C1 .5 0 .5 0 0" dash="0 7" className="top-7 bottom-[calc(var(--merge-lanes-apart)+44px)] left-[13px] w-[25px]" />
      ) : (
        <div className={cn("absolute top-[46.5px] bottom-[calc(var(--merge-lanes-apart)+37px)] left-[36.5px] w-[3px] rounded-t-full bg-current", THEIRS)} />
      )}
      <Ring x={MINE_X} className={cn("top-[5px]", RING_INK[kind])} dash={isOpen ? "0 5.89" : undefined}>
        {kind === "clash" ? (
          <>
            <path d="M0 -3.5V.8" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />
            <circle cy={3.8} r={1.3} fill="currentColor" />
          </>
        ) : null}
        {kind === "blocked" ? <path d="M-3 0H3" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" /> : null}
      </Ring>
      <Ring x={THEIRS_X} className="bottom-[calc(var(--merge-lanes-apart)+21px)] text-[color:var(--color-text-tertiary)]" />
      <div className={cn("absolute bottom-[22px] left-0.5 size-4 rounded-full bg-current", MINE)} />
    </div>
  );
}
