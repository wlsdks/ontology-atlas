import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";

import type { AgentState } from "../../lib/agents-on-branches";
import type { LaneInk } from "../../lib/tree/inks";
import type { LivePlace } from "../../lib/tree/lanes";
import { BRANCH_INK } from "../branch-ink";
import { AFTER_TIME } from "../row-place";
import { AgentMark } from "../side/side-marks";
import { SideName } from "../side/SideName";

/** A branch by its name, in the ink of its line; the folder it is filed under steps back. */
export function BranchName({ name, ink, title = name }: { name: string; ink: LaneInk; title?: string }) {
  return (
    <span title={title} data-branch-name="" className="flex min-w-0">
      <SideName name={name} hasPrefix prefixInk="opacity-80" className={cn("text-body font-[var(--font-weight-emphasis)]", BRANCH_INK[ink])} />
    </span>
  );
}

/** What an agent does on the branch, beside its name. */
export function AgentWords({ state }: { state: AgentState }) {
  const t = useTranslations("atlasGit.agent.row");
  return <span data-tree-agent={state} className={cn("shrink-0 text-body", state === "waiting" ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-secondary)]")}>{t(state)}</span>;
}

/** Where the next commit of the branch will stand. */
export function LiveMark({ place, state, isStill, isInRow = false }: { place: LivePlace; state: AgentState; isStill: boolean; /** Placed from the box of a row, which reaches out before the time. */ isInRow?: boolean }) {
  return (
    <span aria-hidden data-testid="git-live-mark" className={cn("pointer-events-none absolute top-1.5 z-1 -translate-x-1/2", isInRow ? "left-[calc(var(--git-row-out)+--spacing(12.5))]" : AFTER_TIME)} style={{ marginLeft: place.x }}>
      <AgentMark state={state} ink={BRANCH_INK[place.ink]} isStill={isStill} />
    </span>
  );
}
