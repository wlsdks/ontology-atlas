import { memo, useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { truncateMiddlePath } from "@/shared/lib/concept-display/truncate-middle-path";
import { controlClass, RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import type { BesideTitle } from "../../lib/beside-title";
import { MERGED, mergedAlone, readSubject } from "../../lib/read-subject";
import { BRANCH_MENU_KEYS } from "../acts/BranchMenu";
import { CutName } from "../CutName";
import { Subject } from "../history/Subject";
import { ListLine } from "../ListLine";

interface RowPlace {
  /** Its name in the list, by which it is found when the rows move. */
  name: string;
  index: number;
  top: number;
  height: number;
  tabIndex: number;
  onFocus: (index: number) => void;
}

const LEAVING = "pointer-events-none motion-safe:animate-[overlayFadeOut_var(--motion-fast)_var(--motion-ease)_both]";
const HOVER = "hover:bg-[color:var(--color-overlay-1)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";
/** Where every title starts, right of three lines. */
const TITLE = "pl-[calc(2*var(--git-lane-step)+--spacing(4.5))]";
/** The same in a row, whose ground starts `3.5` further left. */
const TITLE_IN_ROW = "pl-[calc(2*var(--git-lane-step)+--spacing(8))]";
/** Letters of a branch's name that stand beside a title; under `NARROW_ROOM` fewer. */
const NAME_LETTERS = 22;
const NAME_LETTERS_NARROW = 18;
const NARROW_ROOM = 345;

const shortName = (name: string): string => name.slice(name.lastIndexOf("/") + 1);

/** Every branch at the end of a twig, and how many commits are only on it. */
export interface TwigWords {
  names: readonly string[];
  commits: number | null;
}

/** One commit of the tree, wherever it stands. A branch's row says the newest commit on it and the branch's name. */
export const TreeCommitRow = memo(function TreeCommitRow({ name: line, kind, commit, index, top, height, tabIndex, room, isOpen, twig, beside, openable, isUnfolded, onOpen, onFocus, onToggle, isLeaving = false }: RowPlace & {
  /** Its branch was merged, and it fades where it stood. */
  isLeaving?: boolean;
  kind: "commit" | "twig" | "inner";
  commit: GitPastCommit;
  /** The column's width: a change of it fits the title again. */
  room: number;
  /** It is the one the page shows. */
  isOpen: boolean;
  twig: TwigWords | null;
  /** The one thing beside a commit's title. */
  beside: BesideTitle | null;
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
  return (
    <ListLine top={top} height={height} {...(isLeaving ? { "aria-hidden": true, inert: true } : { "data-line": line, "data-testid": "git-tree-row", "data-kind": kind, "data-commit": commit.hash, "data-branch": twig === null ? undefined : name })} className={cn("-left-3.5 right-0", isLeaving && LEAVING)}>
      <div className={cn("group relative flex min-w-0 flex-1 items-center gap-3.5 text-body", TITLE_IN_ROW, isOpen ? GIT_ROW_OPEN : cn("mr-2.5 rounded-card pr-2.5", HOVER))}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={twig === null ? `${id}-title` : `${id}-title ${id}-branch`}
          aria-describedby={cn(openable !== null && `${id}-toggle`, beside !== null && `${id}-beside`) || undefined}
          aria-expanded={openable === null ? undefined : isUnfolded}
          aria-keyshortcuts={cn(openable !== null && "ArrowRight ArrowLeft", twig !== null && BRANCH_MENU_KEYS) || undefined}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className="absolute inset-0 rounded-[inherit]"
        />
        {openable === null ? null : (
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
              className: cn("absolute inset-y-0 left-8.5 z-1 w-6.5 justify-end pr-0.5", !isUnfolded && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"),
            })}
          >
            <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "rotate-90")} />
          </button>
        )}
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3.5 whitespace-nowrap">
          <Subject id={`${id}-title`} text={short} quiet={short === title ? "" : MERGED} whole={title} found={null} room={room} className={isOpen ? "text-[color:var(--color-text-primary)]" : "text-[color:var(--color-text-secondary)]"} />
          {twig === null ? null : (
            <>
              <span id={`${id}-branch`} className="sr-only">{twig.commits === null ? t("branch", { name }) : t("branchHolds", { name, count: twig.commits })}</span>
              <span aria-hidden title={twig.names.join("\n")} className={cn("shrink-0 text-label", TERTIARY)}>
                {truncateMiddlePath(shortName(name), room < NARROW_ROOM ? NAME_LETTERS_NARROW : NAME_LETTERS)}
                {others.length === 0 ? null : ` +${others.length}`}
              </span>
            </>
          )}
          {beside === null ? null : <span id={`${id}-beside`} title={beside.text} className={cn("max-w-2/5 shrink-0 truncate text-label", TERTIARY)}>{beside.text}</span>}
        </span>
      </div>
    </ListLine>
  );
});

/** Commits or branches that wait for a press. */
export function TreeMoreRow({ name, index, top, height, tabIndex, words, onPress, onFocus }: RowPlace & { words: string; onPress: () => void }) {
  return (
    <ListLine top={top} height={height} data-line={name} data-testid="git-tree-more" className="-left-3.5 right-0">
      <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("mr-2.5 h-full min-h-0 rounded-card py-0 pr-2.5 text-body", TITLE_IN_ROW, TERTIARY, HOVER)}>
        {/* No role: what a status says is left out of its button's name. */}
        <span aria-live="polite">{words}</span>
      </RowButton>
    </ListLine>
  );
}

/** Which branch the commits under it are of, or in what they are. */
export interface HeadingWords {
  name: string;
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

/** The words of a heading: 20 high, 6 over its first row. */
const HEADING = "items-end gap-2 pb-[6px] text-body";
const KEPT_END = 12;

export function HeadingLine({ name, beside, said = null }: HeadingWords) {
  return (
    <>
      <CutName name={name} keepEnd={KEPT_END} className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" />
      {said !== null ? (
        <span title={said.whole} data-testid="git-tree-said" className="git-fade-in flex shrink-0 grow items-end gap-2 text-[color:var(--color-text-secondary)]">
          {/* In a narrow list the press alone says it, and the name keeps the room. */}
          <span aria-hidden className={cn(said.press !== null && "@max-[1036px]/git:hidden")}>{said.words}</span>
          <span role="status" className="sr-only">{said.whole}</span>
          {said.press === null ? null : <span className="-mb-1 ml-auto shrink-0">{said.press}</span>}
        </span>
      ) : beside === null ? null : <span className={cn("shrink-0", TERTIARY)}>{beside}</span>}
    </>
  );
}

export function TreeHeading({ top, height, ...words }: { top: number; height: number } & HeadingWords) {
  return (
    <ListLine top={top} height={height} data-testid="git-tree-heading" className={cn(HEADING, TITLE, "pr-5")}>
      <HeadingLine {...words} />
    </ListLine>
  );
}

export const STAYING_HEADING = cn("flex", HEADING, TITLE_IN_ROW);

/** In the place of the checked-out branch's commits where it has none of its own. */
export function HeldLine({ top, height, text }: { top: number; height: number; text: string }) {
  return (
    <ListLine top={top} height={height} data-testid="git-tree-held" className={cn("items-center pr-5 text-body", TITLE, TERTIARY)}>
      <span title={text} className="truncate">{text}</span>
    </ListLine>
  );
}
