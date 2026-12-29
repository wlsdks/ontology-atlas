import { useLayoutEffect, useRef, type PointerEvent, type ReactNode } from "react";

import { cn } from "@/shared/lib/cn";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION } from "@/shared/motion/tokens";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../lib/agents-on-branches";
import type { GitPlace } from "../lib/git-place";
import { CutName } from "./CutName";
import { HEAD_NAME, UNDER_SEARCH, useSideOpener } from "./HeadLine";
import { PLACE_GLYPH } from "./side/place-glyph";

/** How much of its end a name cut in the middle keeps. */
const KEPT_END = 12;

/** Every ground, ink and measure of the head, in this one place. */
const LOOK = {
  /** The name's letters start 20 under the title bar. */
  frame: "shrink-0 pt-3.5 pr-5 pb-3",
  mark: "text-[color:var(--color-text-secondary)]",
  facts: "text-body text-[color:var(--color-text-secondary)]",
  answer: "text-body text-[color:var(--color-text-primary)]",
  waiting: "text-body text-[color:var(--color-status-warning)]",
  note: "text-body text-pretty text-[color:var(--color-text-tertiary)]",
} as const;

const KEPT = { 0: "mt-1 empty:hidden", 1: "mt-1 min-h-5", 2: "mt-1 min-h-10" } as const;

/** Facts keep to one line, so the head is as high for every branch; their hint is the whole of them. */
const sayWhole = ({ currentTarget }: PointerEvent<HTMLElement>) => {
  currentTarget.title = currentTarget.scrollWidth > currentTarget.clientWidth ? (currentTarget.textContent ?? "") : "";
};

/** Answers that came in before: on coming back they are simply there. */
const seen = new WeakSet<object>();

/** The words of an answer fade in the one time it is news. */
function useFadeOnce(answer: object | null) {
  const facts = useRef<HTMLParagraphElement>(null);
  const notes = useRef<HTMLDivElement>(null);
  const isReduced = usePrefersReducedMotion();
  useLayoutEffect(() => {
    if (answer === null || seen.has(answer)) return;
    seen.add(answer);
    if (isReduced) return;
    for (const words of [facts.current, notes.current]) words?.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: MOTION.base.duration * 1_000 });
  }, [answer, isReduced]);
  return [facts, notes] as const;
}

/** Over the list: what the sidebar's open entry is, what is known of it, and at its right what can be done with it. */
export function PlaceHead({ kind, name, ink = LOOK.mark, beside = null, under = null, facts, answer = null, agent, note = null, kept = 0, press, className }: {
  kind: GitPlace["kind"];
  name: string;
  /** Of its mark: a branch wears the colour of its line. */
  ink?: string;
  /** How far it is from the branch it follows. */
  beside?: ReactNode;
  /** A line of its own under the name. */
  under?: ReactNode;
  /** `null` where there is nothing to say; `undefined` while it is read, and then the line is kept. */
  facts: ReactNode;
  /** Set where the facts are what an act came to, told aloud too: the answer itself, so it fades in once. */
  answer?: object | null;
  /** What an agent in its own folder does, where another folder has it open. */
  agent?: { state: AgentState; words: ReactNode } | null;
  /** What a press would do or why there is none. */
  note?: ReactNode;
  /** So many lines stand under the facts at least, so what comes late into them moves no row. */
  kept?: 0 | 1 | 2;
  press?: ReactNode;
  className?: string;
}) {
  const Glyph = PLACE_GLYPH[kind];
  const opener = useSideOpener();
  const isAnswer = answer !== null;
  /** Several lines under a name that stands in by the press before it begin where the name does. */
  const inset = opener !== null && under !== null && "pl-10.25";
  const [factsRef, notesRef] = useFadeOnce(answer);
  return (
    <header data-testid="git-place-head" className={cn(LOOK.frame, opener !== null && "pt-3", className)}>
      <div className={cn("flex h-6 items-center", opener === null ? "gap-2" : cn("gap-1.75", UNDER_SEARCH, kind !== "stash" && "pr-7"))}>
        {opener ?? <Glyph aria-hidden size={ICON_SIZE.md} className={cn("shrink-0", ink)} />}
        <h2 className="flex min-w-0 flex-1 items-center gap-2">
          <CutName name={name} keepEnd={KEPT_END} className={HEAD_NAME} />
          {beside}
        </h2>
      </div>
      {under === null ? null : <p className={cn("min-h-5 truncate", LOOK.facts, inset)}>{under}</p>}
      {/* As high as its press, whether it has one or not yet. */}
      <div className={cn("mt-0.5 flex min-h-8 items-center gap-x-3", under !== null && "@max-[1048px]/git:flex-wrap", inset)}>
        {/* With nothing to say of it the press begins where the name does. */}
        <p ref={factsRef} data-testid="git-place-facts" onPointerEnter={isAnswer ? undefined : sayWhole} role={isAnswer ? "status" : undefined} className={cn(facts === null ? "hidden" : "min-w-0 flex-1", under !== null && "@max-[1048px]/git:flex-auto", isAnswer ? LOOK.answer : cn("truncate", LOOK.facts))}>{facts}</p>
        {press ? <div className="shrink-0">{press}</div> : null}
      </div>
      <div ref={notesRef} className={cn(KEPT[kept], inset)}>
        {agent ? <p data-testid="git-place-agent" className={agent.state === "waiting" ? LOOK.waiting : LOOK.facts}>{agent.words}</p> : null}
        {note === null ? null : <div data-testid="git-place-note" className={LOOK.note}>{note}</div>}
      </div>
    </header>
  );
}
