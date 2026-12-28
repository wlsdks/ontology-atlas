import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/shared/lib/cn";

/**
 * One line of a windowed column, placed by its known top. Its place never eases: reduced motion gives every
 * element a transition of a moment, which would paint the old place for one frame.
 */
export function ListLine({ top, height, className, children, ...rest }: {
  top: number;
  height: number;
  className?: string;
  children?: ReactNode;
} & Omit<React.ComponentProps<"li">, "style">) {
  const place: CSSProperties = { height, transform: `translateY(${top}px)` };
  return (
    <li {...rest} style={place} className={cn("absolute inset-x-0 top-0 flex transition-none", className)}>
      {children}
    </li>
  );
}

/** A folder or a day over the rows it holds: 24 high, at the foot of its line's 34. */
export function ListHeading({ top, height, text, live = false, className, ...rest }: {
  top: number;
  height: number;
  text: string;
  live?: boolean;
  className?: string;
  "data-line"?: React.Key;
}) {
  return (
    <ListLine {...rest} top={top} height={height} className="items-end">
      <span role={live ? "status" : undefined} title={text} className={cn("min-w-0 truncate pb-1 text-label leading-label text-[color:var(--color-text-tertiary)]", className)}>
        {text}
      </span>
    </ListLine>
  );
}

/** The words of a day of the history: 20 high, 6 over its first row. */
const DAY = "items-end gap-2 pb-1.5 text-body";

function DayWords({ text, beside }: { text: string; beside: string | null }) {
  return (
    <>
      <span className="shrink-0 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{text}</span>
      {beside === null ? null : <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">{beside}</span>}
    </>
  );
}

/** One day of the history. */
export function DayHeading({ top, height, text, beside }: { top: number; height: number; text: string; beside: string | null }) {
  return (
    <ListLine top={top} height={height} className={DAY}>
      <DayWords text={text} beside={beside} />
    </ListLine>
  );
}

/** Parts a branch's own commits from those the default branch holds too. */
export function CutLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-cut" className={DAY}>
      <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">{text}</span>
    </ListLine>
  );
}

/** Stays over the history while it is scrolled: which day the first line in view is of, or which merge brought it, and how many a search found. */
export function StayingHeading({ height, text, beside, count }: { height: number; text: string; beside: string | null; count: string | null }) {
  return (
    <li data-testid="git-history-place" style={{ height }} className={cn("sticky top-0 z-1 -ml-4 flex bg-[color:var(--color-panel)] pr-5 pl-4", DAY)}>
      <DayWords text={text} beside={beside} />
      {count === null ? null : <span role="status" className="ml-auto shrink-0 text-[color:var(--color-text-tertiary)] tabular-nums">{count}</span>}
    </li>
  );
}
