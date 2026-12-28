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
  facts: "text-body text-[color:var(--color-text-secondary)]",
  answer: "text-body text-[color:var(--color-text-primary)]",
  waiting: "text-body text-[color:var(--color-status-warning)]",
  note: "text-body text-pretty text-[color:var(--color-text-tertiary)]",
} as const;

/** Over the list: what the sidebar's open entry is, what is known of it, and at its right what can be done with it. */
export function PlaceHead({ kind, name, beside = null, facts, isAnswer = false, agent, note = null, press, className }: {
  kind: GitPlace["kind"];
  name: string;
  /** How far it is from the branch it follows. */
  beside?: ReactNode;
  /** `null` where there is nothing to say; `undefined` while it is read, and then the line is kept. */
  facts: ReactNode;
  /** The facts are what an act just came to, told aloud too. */
  isAnswer?: boolean;
  /** What an agent in its own folder does, where another folder has it open. */
  agent?: { state: AgentState; words: ReactNode } | null;
  /** What a press would do or why there is none. */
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
        {facts === null ? null : <p data-testid="git-place-facts" role={isAnswer ? "status" : undefined} className={cn("mt-1 min-h-5", isAnswer ? LOOK.answer : LOOK.facts)}>{facts}</p>}
        {agent ? <p data-testid="git-place-agent" className={agent.state === "waiting" ? LOOK.waiting : LOOK.facts}>{agent.words}</p> : null}
        {note === null ? null : <p data-testid="git-place-note" className={LOOK.note}>{note}</p>}
      </div>
      {press ? <div className="shrink-0 pt-1">{press}</div> : null}
    </header>
  );
}
