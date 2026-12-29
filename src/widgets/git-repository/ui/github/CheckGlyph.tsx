import { CircleCheck, CircleDashed, CircleMinus, CirclePause, CircleX, type LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/cn";

import type { MarkState } from "../../lib/github/check-states";

const GLYPH: Readonly<Record<Exclude<MarkState, "running" | "none" | "unknown">, LucideIcon>> = {
  waiting: CirclePause,
  failed: CircleX,
  queued: CircleDashed,
  cancelled: CircleMinus,
  passed: CircleCheck,
  skipped: CircleMinus,
};

export const CHECK_INK: Readonly<Record<MarkState, string>> = {
  waiting: "text-[color:var(--color-status-warning)]",
  failed: "text-[color:var(--color-danger-text)]",
  running: "text-[color:var(--color-text-secondary)]",
  queued: "text-[color:var(--color-text-tertiary)]",
  cancelled: "text-[color:var(--color-text-tertiary)]",
  passed: "text-[color:var(--color-status-success)]",
  skipped: "text-[color:var(--color-text-tertiary)]",
  none: "text-[color:var(--color-text-quaternary)]",
  unknown: "text-[color:var(--color-text-quaternary)]",
};
/** Of the state's word: what passed asks for no eye, so its word steps back. */
export const CHECK_WORD: Readonly<Record<MarkState, string>> = { ...CHECK_INK, passed: "text-[color:var(--color-text-secondary)]", none: "text-[color:var(--color-text-tertiary)]", unknown: "text-[color:var(--color-text-tertiary)]" };

/** A state by its shape and its ink, never by colour alone. It stands still, also for a run that went on when it was seen. */
export function CheckGlyph({ state, size, className, ...place }: { state: MarkState; size: number; className?: string; x?: number; y?: number }) {
  const ink = cn("shrink-0", CHECK_INK[state], className);
  if (state === "running" || state === "none" || state === "unknown")
    return (
      <svg {...place} aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={ink}>
        {state === "running" ? <path d="M12 7a5 5 0 0 1 0 10z" fill="currentColor" strokeLinejoin="round" /> : null}
        {state === "unknown" ? <circle cx={12} cy={12} r={5} fill="currentColor" stroke="none" opacity={0.7} /> : <circle cx={12} cy={12} r={10} />}
      </svg>
    );
  const Glyph = GLYPH[state];
  return <Glyph {...place} aria-hidden size={size} className={ink} />;
}
