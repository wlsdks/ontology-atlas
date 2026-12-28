import type { ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../lib/agents-on-branches";
import type { GitPlace } from "../lib/git-place";
import { CutName } from "./CutName";
import { PLACE_GLYPH } from "./side/place-glyph";

/** A longer name is cut in its middle, for a list of 376 with a press beside holds about this much. */
const WHOLE_UP_TO = 30;
const KEPT_END = 12;

/** Every ground, ink and measure of the head, in this one place. */
const LOOK = {
  frame: "flex shrink-0 items-start gap-3 pt-3.5 pr-5 pb-2",
  name: "text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]",
  mark: "text-[color:var(--color-text-tertiary)]",
  facts: "min-h-5 text-body text-[color:var(--color-text-secondary)]",
  waiting: "min-h-5 text-body text-[color:var(--color-status-warning)]",
  note: "min-h-5 text-body text-pretty text-[color:var(--color-text-tertiary)]",
} as const;

/** Over the list: what the sidebar's open entry is, what is known of it, and at its right what can be done with it. */
export function PlaceHead({ kind, name, beside = null, facts, agent, note = null, press, className }: {
  kind: GitPlace["kind"];
  name: string;
  /** How far it is from the branch it follows. */
  beside?: ReactNode;
  /** `null` while nothing is known to say; the line is kept, so what stands under it stays put. */
  facts: ReactNode;
  /** What an agent in its own folder does, where another folder has it open: a line kept while none is seen. */
  agent?: { state: AgentState | null; words: ReactNode };
  /** What a press would do or why there is none; a kept line too. */
  note?: ReactNode;
  press?: ReactNode;
  className?: string;
}) {
  const Glyph = PLACE_GLYPH[kind];
  return (
    <header data-testid="git-place-head" className={cn(LOOK.frame, className)}>
      <div className="min-w-0 flex-1">
        <h2 className="flex h-5 items-center gap-2">
          <Glyph aria-hidden size={ICON_SIZE.md} className={cn("shrink-0", LOOK.mark)} />
          <CutName name={name} wholeUpTo={WHOLE_UP_TO} keepEnd={KEPT_END} className={LOOK.name} />
          {beside}
        </h2>
        <p data-testid="git-place-facts" className={cn("mt-1", LOOK.facts)}>{facts}</p>
        {agent ? <p data-testid="git-place-agent" className={agent.state === "waiting" ? LOOK.waiting : LOOK.facts}>{agent.words}</p> : null}
        <p data-testid="git-place-note" className={LOOK.note}>{note}</p>
      </div>
      {press ? <div className="shrink-0 pt-1">{press}</div> : null}
    </header>
  );
}
