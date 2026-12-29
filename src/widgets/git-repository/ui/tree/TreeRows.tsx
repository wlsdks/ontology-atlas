import { memo, useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { controlClass, RowButton } from "@/shared/ui";
import { GIT_LIST_GROUND, GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { AgentState } from "../../lib/agents-on-branches";
import type { BesideTitle } from "../../lib/beside-title";
import { MERGED, mergedAlone, readSubject } from "../../lib/read-subject";
import type { LaneInk } from "../../lib/tree/inks";
import type { LivePlace } from "../../lib/tree/lanes";
import { ROW_MENU_KEYS } from "../acts/RowMenuPress";
import { NOT_IN_COLUMNS, RowFacts } from "../history/RowFacts";
import { Subject } from "../history/Subject";
import { CommitMarks } from "../github/CommitMarks";
import { ListLine, STEPS_BACK } from "../ListLine";
import { BRANCH_INK } from "../branch-ink";
import { TITLE_UNDER_MENU, TitleMenu } from "../TitleMenu";
import { TagMark } from "../TagMark";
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
/** Where every title starts, right of three lines. */
const TITLE = "pl-[calc(2*var(--git-lane-step)+--spacing(3.25))]";
/** The same in a row, whose box starts `--git-row-out` further left. */
const TITLE_IN_ROW = "pl-[calc(var(--git-row-out)+2*var(--git-lane-step)+--spacing(3.25))]";
/** The name of a branch over its newest commit: 20 high, 10 under what stands over it. */
const NAME_LINE = "flex h-[30px] min-w-0 shrink-0 items-end gap-2";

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
export const TreeCommitRow = memo(function TreeCommitRow({ name: line, kind, commit, index, top, height, tabIndex, room, isOpen, twig, beside, otherAuthor = null, day, openable, isUnfolded, onOpen, onFocus, onToggle, isLeaving = false }: RowPlace & {
  /** Its branch was merged, and it fades where it stood. */
  isLeaving?: boolean;
  kind: "commit" | "twig" | "inner" | "live";
  commit: GitPastCommit;
  /** The column's width: a change of it fits the title again. */
  room: number;
  /** It is the one the page shows. */
  isOpen: boolean;
  twig: TwigWords | null;
  /** The one thing beside a commit's title. */
  beside: BesideTitle | null;
  /** Who made it, where that is not the person here. */
  otherAuthor?: string | null;
  /** On the newest commit of each day, where nothing over it says the day. */
  day: string | null;
  /** What Right opens, said in words; `null` where nothing stands under the row. */
  openable: string | null;
  isUnfolded: boolean;
  onOpen: (hash: string) => void;
  onToggle: (index: number, isOpen: boolean) => void;
}) {
  const t = useTranslations("atlasGit.tree");
  const id = useId();
  const { title } = readSubject(commit);
  const short = commit.merge ? mergedAlone(title) : title;
  const [name = "", ...others] = twig?.names ?? [];
  const hasTitle = kind !== "live";
  return (
    <ListLine top={top} height={height} {...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-line": line, "data-testid": "git-tree-row", "data-kind": kind, "data-commit": commit.hash, "data-branch": twig === null ? undefined : name })} className={cn("-left-(--git-row-out) right-0", isLeaving && LEAVING)}>
      <div className={cn("group relative flex min-w-0 flex-1 flex-col text-body", TITLE_IN_ROW, "mr-1.5 pr-3.5", isOpen ? GIT_ROW_OPEN : cn("rounded-card", HOVER))}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={cn(hasTitle && `${id}-title`, twig !== null && `${id}-branch`, twig?.agent && `${id}-agent`)}
          aria-describedby={cn(openable !== null && `${id}-toggle`, beside !== null && `${id}-beside`, day !== null && `${id}-day`) || undefined}
          aria-expanded={openable === null ? undefined : isUnfolded}
          aria-keyshortcuts={cn(openable !== null && "ArrowRight ArrowLeft", ROW_MENU_KEYS)}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className="absolute inset-0 rounded-[inherit]"
        />
        {openable === null || twig !== null ? null : (
          <button
            type="button"
            id={`${id}-toggle`}
            data-testid="git-tree-toggle"
            aria-label={openable}
            title={openable}
            aria-expanded={isUnfolded}
            tabIndex={tabIndex}
            onFocus={() => onFocus(index)}
            onClick={() => onToggle(index, !isUnfolded)}
            className={controlClass({
              shape: "link",
              tone: "secondary",
              hoverInk: "strong",
              className: cn("absolute bottom-0 left-8.5 z-1 h-[32px] w-6.5 justify-end pr-0.5", !isUnfolded && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"),
            })}
          >
            <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "rotate-90")} />
          </button>
        )}
        {twig === null ? null : (
          <span className={cn("pointer-events-none relative whitespace-nowrap", NAME_LINE)}>
            <span id={`${id}-branch`} className="sr-only">{twig.commits === null ? t("branch", { name }) : t("branchHolds", { name, count: twig.commits })}</span>
            <span aria-hidden className="flex min-w-0 items-baseline gap-2">
              <BranchName name={name} ink={twig.ink} title={twig.names.join("\n")} />
              {others.length === 0 ? null : <span className={cn("shrink-0 text-label", TERTIARY)}>+{others.length}</span>}
            </span>
            {twig.agent === null ? null : <span id={`${id}-agent`} className="shrink-0"><AgentWords state={twig.agent.state} /></span>}
            {openable === null ? null : (
              <button
                type="button"
                id={`${id}-toggle`}
                data-testid="git-tree-toggle"
                aria-expanded={isUnfolded}
                tabIndex={tabIndex}
                onFocus={() => onFocus(index)}
                onClick={() => onToggle(index, !isUnfolded)}
                className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: "pointer-events-auto z-1 -mb-0.5 ml-auto h-6 shrink-0 gap-1 text-label tabular-nums" })}
              >
                {openable}
                <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "rotate-90")} />
              </button>
            )}
          </span>
        )}
        {hasTitle ? (
          <span className="pointer-events-none relative flex h-[32px] min-w-0 shrink-0 items-center gap-3.5 whitespace-nowrap">
            <Subject id={`${id}-title`} text={short} quiet={short === title ? "" : MERGED} whole={title} found={null} room={room} className={cn(TITLE_UNDER_MENU, isOpen ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]")} />
            {isLeaving ? null : <TitleMenu />}
            {beside === null ? null : beside.as === "tag" ? (
              <TagMark id={`${id}-beside`} title={commit.tags.join("\n")} more={beside.more} className="max-w-2/5">{beside.text}</TagMark>
            ) : (
              <span id={`${id}-beside`} title={beside.text} className={cn("max-w-2/5 shrink-0 truncate text-label", TERTIARY, beside.as === "words" && NOT_IN_COLUMNS)}>{beside.text}</span>
            )}
            {day === null ? null : <time id={`${id}-day`} data-testid="git-tree-day" dateTime={commit.isoTime} className={cn("shrink-0 text-label", TERTIARY, NOT_IN_COLUMNS)}>{day}</time>}
            <CommitMarks hash={commit.hash} />
            <RowFacts commit={commit} otherAuthor={otherAuthor} />
          </span>
        ) : null}
      </div>
      {twig?.agent ? <LiveMark {...twig.agent} isInRow /> : null}
    </ListLine>
  );
});

/** Commits or branches that wait for a press. */
export function TreeMoreRow({ name, index, top, height, tabIndex, words, onPress, onFocus }: RowPlace & { words: string; onPress: () => void }) {
  return (
    <ListLine top={top} height={height} data-line={name} data-testid="git-tree-more" className="-left-(--git-row-out) right-0">
      <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("mr-1.5 h-full min-h-0 rounded-card py-0 pr-3.5 text-body", TITLE_IN_ROW, TERTIARY, HOVER)}>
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

const HEADING = "items-end gap-2 text-body";

export function HeadingLine({ name, ink, agent, beside, said = null }: HeadingWords) {
  return (
    <>
      {ink === null ? <span title={name} className="truncate font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span> : <BranchName name={name} ink={ink} />}
      {said !== null ? (
        <span title={said.whole} data-testid="git-tree-said" className="git-fade-in flex shrink-0 grow items-end gap-2 text-[color:var(--color-text-secondary)]">
          <span aria-hidden>{said.words}</span>
          <span role="status" className="sr-only">{said.whole}</span>
          {said.press === null ? null : <span className="-mb-1 ml-auto shrink-0">{said.press}</span>}
        </span>
      ) : beside === null ? null : <span className={cn("shrink-0", TERTIARY)}>{beside}</span>}
      {agent === null || said !== null ? null : <AgentWords state={agent.state} />}
    </>
  );
}

export function TreeHeading({ line, top, height, ...words }: { line: string; top: number; height: number } & HeadingWords) {
  return (
    <ListLine top={top} height={height} data-line={line} data-testid="git-tree-heading" className={cn(HEADING, TITLE, "pr-5")}>
      <HeadingLine {...words} />
      {words.agent === null ? null : <LiveMark {...words.agent} />}
    </ListLine>
  );
}

/** The ground under a branch's name and its commits, in the ink of its line, so that where it begins and ends is seen. */
export function BranchGround({ top, height, ink }: { top: number; height: number; ink: LaneInk }) {
  return (
    <li aria-hidden role="presentation" data-testid="git-branch-ground" data-ink={ink} style={{ height, transform: `translateY(${top}px)` }} className={cn("pointer-events-none absolute top-0 right-2.5 -left-3.5 rounded-card transition-none", STEPS_BACK, BRANCH_INK[ink], "bg-[color:var(--git-branch-ground)]")} />
  );
}

/** Stays over the list: of which branch the first line in view is. */
export function StayingBranch({ height, ...words }: { height: number } & HeadingWords) {
  return (
    <li data-testid="git-history-place" style={{ height }} className={cn("sticky top-0 z-1 -ml-(--git-row-out) flex pr-5", GIT_LIST_GROUND, HEADING, TITLE_IN_ROW)}>
      <span className={cn("flex min-w-0 flex-1 items-end gap-2", STEPS_BACK)}><HeadingLine {...words} /></span>
      {words.agent === null ? null : <LiveMark {...words.agent} isInRow />}
    </li>
  );
}

/** In the place of the checked-out branch's commits where it has none of its own. */
export function HeldLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-tree-held" className={cn("items-center pr-5 text-body", TITLE, TERTIARY)}>
      <span title={text} className="truncate">{text}</span>
    </ListLine>
  );
}
