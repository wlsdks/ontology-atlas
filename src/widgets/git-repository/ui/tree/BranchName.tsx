import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";

import type { AgentState } from "../../lib/agents-on-branches";
import type { LaneInk } from "../../lib/tree/inks";
import type { LivePlace } from "../../lib/tree/lanes";
import { BRANCH_INK } from "../branch-ink";
import { AgentMark } from "../side/side-marks";
import { SideName } from "../side/SideName";

const TERTIARY = "text-[color:var(--color-text-tertiary)]";

/** A branch by its name, in the ink of its line; the folder it is filed under steps back. */
export function BranchName({ name, ink, title = name }: { name: string; ink: LaneInk; title?: string }) {
  return (
    <span title={title} data-branch-name="" className="flex min-w-0">
      <SideName name={name} hasPrefix prefixInk={TERTIARY} className={cn("text-body font-[var(--font-weight-emphasis)]", BRANCH_INK[ink])} />
    </span>
  );
}

/** What an agent does on the branch, beside its name. */
export function AgentWords({ state }: { state: AgentState }) {
  const t = useTranslations("atlasGit.agent.row");
  return <span data-tree-agent={state} className={cn("shrink-0 text-label leading-body", state === "waiting" ? "text-[color:var(--color-status-warning)]" : "text-[color:var(--color-text-secondary)]")}>{t(state)}</span>;
}

/** Where the next commit of the branch will stand. `edge` is how far left of the lines its holder starts. */
export function LiveMark({ place, state, isStill, isInRow = false }: { place: LivePlace; state: AgentState; isStill: boolean; /** Placed from the box of a row, which reaches out before the lines. */ isInRow?: boolean }) {
  return (
    <span aria-hidden data-testid="git-live-mark" className="pointer-events-none absolute top-3 z-1 -translate-x-1/2" style={{ left: isInRow ? `calc(var(--git-row-out) + ${place.x}px)` : place.x }}>
      <AgentMark state={state} ink={BRANCH_INK[place.ink]} isStill={isStill} />
    </span>
  );
}
