import { memo, useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { controlClass, RowButton } from "@/shared/ui";
import { GIT_LIST_GROUND, GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";
import type { LaneInk } from "../../lib/tree/inks";
import type { LivePlace } from "../../lib/tree/lanes";
import { ROW_MENU_KEYS } from "../acts/RowMenuPress";
import { BRANCH_INK } from "../branch-ink";
import { CommitLine, CommitSpots, describedBy, FoldPress, type CommitWords } from "../history/CommitLine";
import { ListLine, STEPS_BACK } from "../ListLine";
import { AFTER_LINES, AFTER_LINES_IN_ROW, ALONE_ONLY, BESIDE_ONLY, ROW_BOX, ROW_LINE } from "../row-place";
import { AgentWords, BranchName, LiveMark } from "./BranchName";

interface RowPlace {
  /** Its name in the list, by which it is found when the rows move. */
  name: string;
  index: number;
  top: number;
  height: number;
  tabIndex: number;
  onFocus: (index: number) => void;
}

/** Gone before the rows over it, on their way down, come to where it stands. */
const LEAVING = "pointer-events-none motion-safe:animate-[overlayFadeOut_calc(var(--motion-fast)/2)_var(--motion-ease)_both]";
const HOVER = "hover:bg-[color:var(--color-overlay-1)] in-data-menu-open:bg-[color:var(--color-overlay-1)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";

/** An agent on a branch, and where the next commit will stand. */
export interface AgentPlace {
  state: AgentState;
  place: LivePlace;
  /** The sidebar moves for it, and one branch moves in one place. */
  isStill: boolean;
}

/** Every branch at the end of a twig, and how many commits are only on it. */
export interface TwigWords {
  names: readonly string[];
  commits: number | null;
  ink: LaneInk;
  agent: AgentPlace | null;
}

/** One commit of the tree, wherever it stands. A branch's row says its name, and under it the newest commit on it; `live` has none yet. */
export const TreeCommitRow = memo(function TreeCommitRow({ name: line, kind, index, top, height, tabIndex, isOpen, twig, mark, openable, isUnfolded, onOpen, onFocus, onToggle, isLeaving = false, ...words }: RowPlace & CommitWords & {
  /** Its branch was merged, and it fades where it stood. */
  isLeaving?: boolean;
  kind: "commit" | "twig" | "inner" | "live";
  /** It is the one the page shows. */
  isOpen: boolean;
  twig: TwigWords | null;
  /** Where it stands on the lines, from the first lane on. */
  mark: number;
  /** What Right opens, said in words; `null` where nothing stands under the row. */
  openable: string | null;
  isUnfolded: boolean;
  onOpen: (hash: string) => void;
  onToggle: (index: number, isOpen: boolean) => void;
}) {
  const t = useTranslations("atlasGit.tree");
  const id = useId();
  const { commit } = words;
  const [name = "", ...others] = twig?.names ?? [];
  const hasTitle = kind !== "live";
  return (
    <ListLine top={top} height={height} {...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-line": line, "data-testid": "git-tree-row", "data-kind": kind, "data-commit": commit.hash, "data-branch": twig === null ? undefined : name })} className={cn(ROW_LINE, isLeaving && LEAVING)}>
      <div className={cn("group relative flex flex-col pr-3.5 pl-(--git-row-out)", ROW_BOX, isOpen ? GIT_ROW_OPEN : cn("rounded-card", HOVER))}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={cn(hasTitle && `${id}-title`, twig !== null && `${id}-branch`, twig?.agent && `${id}-agent`)}
          aria-describedby={cn(openable !== null && `${id}-toggle`, hasTitle && describedBy(id, words)) || undefined}
          aria-expanded={openable === null ? undefined : isUnfolded}
          aria-keyshortcuts={cn(openable !== null && "ArrowRight ArrowLeft", ROW_MENU_KEYS)}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className="absolute inset-0 rounded-[inherit]"
        >
          {hasTitle ? <CommitSpots commit={commit} mark={mark} /> : null}
        </RowButton>
        {openable === null || twig !== null ? null : <FoldPress id={`${id}-toggle`} testId="git-tree-toggle" label={openable} isOpen={isUnfolded} tabIndex={tabIndex} onFocus={() => onFocus(index)} onToggle={() => onToggle(index, !isUnfolded)} />}
        {twig === null ? null : (
          <span className={cn("pointer-events-none relative flex h-7 min-w-0 shrink-0 items-center gap-2 whitespace-nowrap", AFTER_LINES)}>
            <span id={`${id}-branch`} className="sr-only">{twig.commits === null ? t("branch", { name }) : t("branchHolds", { name, count: twig.commits })}</span>
            <span aria-hidden className="flex min-w-0 items-baseline gap-2">
              <BranchName name={name} ink={twig.ink} title={twig.names.join("\n")} />
              {others.length === 0 ? null : <span className={cn("shrink-0 text-label", SECONDARY)}>+{others.length}</span>}
            </span>
            {twig.agent === null ? null : <span id={`${id}-agent`} className="shrink-0"><AgentWords state={twig.agent.state} /></span>}
            {openable === null ? null : (
              <button
                type="button"
                id={`${id}-toggle`}
                data-testid="git-tree-toggle"
                aria-label={openable}
                aria-expanded={isUnfolded}
                tabIndex={tabIndex}
                onFocus={() => onFocus(index)}
                onClick={() => onToggle(index, !isUnfolded)}
                className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: "pointer-events-auto z-1 h-7 shrink-0 gap-0.5 text-body tabular-nums" })}
              >
                <span className={ALONE_ONLY}>{openable}</span>
                {twig.commits === null || twig.agent !== null ? null : <span className={BESIDE_ONLY}>{twig.commits}</span>}
                <ChevronRight aria-hidden size={ICON_SIZE.md} className={cn("transition-transform", isUnfolded && "rotate-90")} />
              </button>
            )}
          </span>
        )}
        {hasTitle ? <CommitLine id={id} hasMenu={!isLeaving} {...words} /> : null}
      </div>
      {twig?.agent ? <LiveMark {...twig.agent} isInRow /> : null}
    </ListLine>
  );
});

/** Commits or branches that wait for a press. */
export function TreeMoreRow({ name, index, top, height, tabIndex, words, onPress, onFocus }: RowPlace & { words: string; onPress: () => void }) {
  return (
    <ListLine top={top} height={height} data-line={name} data-testid="git-tree-more" className={ROW_LINE}>
      <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("mr-1.5 h-full min-h-0 rounded-card py-0 pr-3.5 text-body", AFTER_LINES_IN_ROW, SECONDARY, HOVER)}>
        {/* No role: what a status says is left out of its button's name. */}
        <span aria-live="polite">{words}</span>
      </RowButton>
    </ListLine>
  );
}

/** Which branch the commits under it are of, or in what they are. */
export interface HeadingWords {
  name: string;
  /** Of the branch's line; `null` where the words name no branch. */
  ink: LaneInk | null;
  agent: AgentPlace | null;
  beside: string | null;
  /** What an act on the branch came to, in place of `beside`. */
  said?: HeadingAnswer | null;
}

export interface HeadingAnswer {
  words: string;
  /** The whole of it, for a listener and on hover. */
  whole: string;
  press: ReactNode;
}

const HEADING = "items-center gap-2 text-body whitespace-nowrap";

export function HeadingLine({ name, ink, agent, beside, said = null }: HeadingWords) {
  return (
    <>
      {ink === null ? <span title={name} className="truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span> : <BranchName name={name} ink={ink} />}
      {said !== null ? (
        <span title={said.whole} data-testid="git-tree-said" className="git-fade-in flex shrink-0 grow items-center gap-2 text-[color:var(--color-text-secondary)]">
          <span aria-hidden>{said.words}</span>
          <span role="status" className="sr-only">{said.whole}</span>
          {said.press === null ? null : <span className="ml-auto shrink-0">{said.press}</span>}
        </span>
      ) : beside === null ? null : <span className={cn("shrink-0", TERTIARY)}>{beside}</span>}
      {agent === null || said !== null ? null : <AgentWords state={agent.state} />}
    </>
  );
}

export function TreeHeading({ line, top, height, time, ...words }: { line: string; top: number; height: number; /** In the place of the time of the rows under it. */ time: string | null } & HeadingWords) {
  return (
    <ListLine top={top} height={height} data-line={line} data-testid="git-tree-heading" className={cn(HEADING, AFTER_LINES, "pr-5")}>
      {time === null ? null : <span data-testid="git-tree-today" className={cn("absolute left-0 w-9.5 text-right", SECONDARY)}>{time}</span>}
      <HeadingLine {...words} />
      {words.agent === null ? null : <LiveMark {...words.agent} />}
    </ListLine>
  );
}

/** The ground under a branch's name and its commits, in the ink of its line, so that where it begins and ends is seen. */
export function BranchGround({ top, height, ink }: { top: number; height: number; ink: LaneInk }) {
  return (
    <li aria-hidden role="presentation" data-testid="git-branch-ground" data-ink={ink} style={{ height, transform: `translateY(${top}px)` }} className={cn("pointer-events-none absolute top-0 right-1.5 -left-(--git-row-out) rounded-card transition-none", STEPS_BACK, BRANCH_INK[ink], "bg-[color:var(--git-branch-ground)]")} />
  );
}

/** Stays over the list: of which branch the first line in view is. */
export function StayingBranch({ height, ...words }: { height: number } & HeadingWords) {
  return (
    <li data-testid="git-history-place" style={{ height }} className={cn("sticky top-0 z-1 -ml-(--git-row-out) flex pr-5", GIT_LIST_GROUND, HEADING, AFTER_LINES_IN_ROW)}>
      <span className={cn("flex min-w-0 flex-1 items-center gap-2", STEPS_BACK)}><HeadingLine {...words} /></span>
      {words.agent === null ? null : <LiveMark {...words.agent} isInRow />}
    </li>
  );
}

/** In the place of the checked-out branch's commits where it has none of its own. */
export function HeldLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-tree-held" className={cn("items-center pr-5 text-body", AFTER_LINES, SECONDARY)}>
      <span title={text} className="truncate">{text}</span>
    </ListLine>
  );
}
