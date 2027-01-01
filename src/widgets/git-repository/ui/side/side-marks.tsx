import { Check, GitBranch } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";

const MARK = { "aria-hidden": true, width: 16, height: 16, viewBox: "0 0 16 16" } as const;

/** Where the person stands. */
export function HereMark() {
  return (
    <svg {...MARK} className="text-[color:var(--color-indigo-accent)]">
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="8" cy="8" r="2.75" fill="currentColor" />
    </svg>
  );
}

/** The branch has a line of this colour in History. */
export function LaneMark({ ink }: { ink: string }) {
  return <GitBranch aria-hidden data-side-lane="" size={ICON_SIZE.md} strokeWidth={2.1} className={ink} />;
}

/** A branch without a line in History: the same shape, and no colour to look for there. */
export function PlainBranchMark() {
  return <GitBranch aria-hidden size={ICON_SIZE.md} className="text-[color:var(--color-text-quaternary)]" />;
}

/** The default branch has all of it. */
export function MergedMark() {
  return <Check aria-hidden size={ICON_SIZE.md} className="text-[color:var(--color-text-tertiary)]" />;
}

/** What goes on in a branch, by its shape: colour never says alone that it waits. `ink` is the branch's own. */
export function AgentMark({ state, ink = "text-[color:var(--color-text-secondary)]", isStill = false }: { state: AgentState; ink?: string; /** It moves elsewhere on the screen. */ isStill?: boolean }) {
  if (state === "waiting")
    return (
      <svg {...MARK} className="text-[color:var(--color-status-warning)]">
        <path d="M8 2.5 13.5 8 8 13.5 2.5 8z" fill="currentColor" />
      </svg>
    );
  if (state === "working" || state === "changing")
    return (
      <span aria-hidden data-agent-moves={isStill ? undefined : ""} className={cn("flex size-4 items-center justify-center", ink)}>
        <span className={cn("size-[7px] bg-current", isStill ? "rounded-full" : "motion-writing-dot [--color-source-page:currentColor]")} />
      </span>
    );
  return (
    <svg {...MARK} className={ink}>
      <circle cx="8" cy="8" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
