import { memo, useId } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { controlClass, RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { besideTitle, type BesideTitle } from "../../lib/beside-title";
import { canOpen, type LandedRow } from "../../lib/landed-rows";
import { MERGED, mergedAlone, readSubject } from "../../lib/read-subject";
import { CommitMarks } from "../github/CommitMarks";
import { ListLine } from "../ListLine";
import { ROW_MENU_KEYS } from "../acts/RowMenuPress";
import { TagMark } from "../TagMark";
import { TITLE_UNDER_MENU, TitleMenu } from "../TitleMenu";
import { NOT_IN_COLUMNS, RowFacts } from "./RowFacts";
import { Found, Subject } from "./Subject";

/** What a row hears and says in either of its forms. */
interface RowPlace {
  index: number;
  top: number;
  height: number;
  isOpen: boolean;
  tabIndex: number;
  /** The column's width: a change of it fits the subject again. */
  room: number;
  found: string | null;
  onOpen: (hash: string) => void;
  onFocus: (index: number) => void;
}

const HOVER = "hover:bg-[color:var(--color-overlay-1)]";
const TERTIARY = "text-[color:var(--color-text-tertiary)]";
const SECONDARY = "text-[color:var(--color-text-secondary)]";

/** What a row says beside its title, whole: the title gives way to it, and only a very long name is cut. */
function Beside({ id, beside, found, label }: { id?: string; beside: BesideTitle; found: string | null; label?: string }) {
  const { text, as, more } = beside;
  if (as === "tag") return <TagMark id={id} title={text} more={more} className="max-w-3/5"><Found text={text} found={found} /></TagMark>;
  return (
    <span
      id={id}
      title={label ?? text}
      className={cn("max-w-3/5 shrink-0 truncate", as === "words" && found === null && NOT_IN_COLUMNS, as === "remote" ? cn("font-mono text-label", SECONDARY) : TERTIARY)}
    >
      <Found text={text} found={found} />
    </span>
  );
}

const inkOf = (isOpen: boolean) => (isOpen ? "text-[color:var(--color-text-primary)]" : SECONDARY);

/** One commit of the branch: what it did, and one thing beside it. A merge opens in place to the commits it brought. */
export const LandedCommitRow = memo(function LandedCommitRow({ commit, index, top, height, isOpen, tabIndex, room, found, otherAuthor, upstream, isOwn, isUnfolded, onOpen, onFocus, onToggle }: RowPlace & {
  commit: GitPastCommit;
  /** Who made it, where that is not the person here. */
  otherAuthor: string | null;
  /** The remote's branch, on the commit it stands on where newer ones are only here. */
  upstream: string | null;
  /** The default branch does not hold it yet. */
  isOwn: boolean;
  /** The commits it brought stand under it. */
  isUnfolded: boolean;
  onToggle: (merge: string, isOpen: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const beside = besideTitle(commit, { upstream, otherAuthor, found });
  const { title } = readSubject(commit);
  const short = commit.merge ? mergedAlone(title) : title;
  // What a search found stays in sight.
  const isFoundShort = found === null || short.toLowerCase().includes(found.toLowerCase());
  const brought = t("history.brought", { count: commit.brought ?? 0 });
  return (
    <ListLine top={top} height={height} data-testid="git-commit-row" data-commit={commit.hash} data-own={isOwn || undefined} className="-left-(--git-row-out) right-0">
      <div className={cn("group relative flex min-w-0 flex-1 items-center gap-3.5 mr-1.5 pr-3.5 pl-[calc(var(--git-row-out)+--spacing(4.25))] text-body", isOpen ? GIT_ROW_OPEN : cn("rounded-card", HOVER))}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={`${id}-title`}
          aria-describedby={beside === null ? undefined : `${id}-beside`}
          aria-keyshortcuts={ROW_MENU_KEYS}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className="absolute inset-0 rounded-[inherit]"
        />
        {canOpen(commit) ? (
          <button
            type="button"
            data-testid="git-merge-toggle"
            aria-label={brought}
            title={brought}
            aria-expanded={isUnfolded}
            tabIndex={tabIndex}
            onFocus={() => onFocus(index)}
            onClick={() => onToggle(commit.hash, !isUnfolded)}
            className={controlClass({
              shape: "link",
              tone: "muted",
              hoverInk: "strong",
              className: cn("absolute inset-y-0 left-(--git-row-out) z-1 w-4.25 justify-end pr-0.75", !isOpen && !isUnfolded && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"),
            })}
          >
            <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "rotate-90")} />
          </button>
        ) : null}
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3.5 whitespace-nowrap">
          <Subject id={`${id}-title`} text={isFoundShort ? short : title} quiet={isFoundShort && short !== title ? MERGED : ""} whole={title} found={found} room={room} className={cn(TITLE_UNDER_MENU, inkOf(isOpen))} />
          <TitleMenu />
          {beside === null ? null : <Beside id={`${id}-beside`} beside={beside} found={found} label={beside.text === upstream ? t("history.upstreamHere", { upstream }) : undefined} />}
          <CommitMarks hash={commit.hash} />
          <RowFacts commit={commit} otherAuthor={otherAuthor} />
        </span>
      </div>
    </ListLine>
  );
});

/** What stands under an opened merge, on one ground of its own. */
const INSET = "mr-1.5 ml-2 min-w-0 flex-1 bg-[color:var(--color-overlay-1)]";

/** One commit that a merge brought. */
export const MergedCommitRow = memo(function MergedCommitRow({ row, index, top, height, isOpen, tabIndex, room, found, otherAuthor, onOpen, onFocus }: RowPlace & { row: LandedRow & { kind: "merged" }; otherAuthor: string | null }) {
  const { commit, isFirst, isLast } = row;
  const { scope, title } = readSubject(commit);
  const id = useId();
  return (
    <ListLine top={top} height={height} data-testid="git-merged-row" data-commit={commit.hash}>
      <div className={cn(INSET, isFirst && "rounded-t-card", isLast && "rounded-b-card")}>
        <div className={cn("relative flex h-8 min-w-0 items-center rounded-chip pr-3.5 pl-3.5 text-body", isOpen ? "bg-[color:var(--color-canvas)]" : HOVER)}>
          <RowButton
            data-row-index={index}
            tabIndex={tabIndex}
            aria-current={isOpen ? "true" : undefined}
            aria-labelledby={`${id}-title`}
            aria-describedby={scope === null ? undefined : `${id}-beside`}
            aria-keyshortcuts={ROW_MENU_KEYS}
            onFocus={() => onFocus(index)}
            onClick={() => onOpen(commit.hash)}
            className="absolute inset-0 rounded-[inherit]"
          />
          <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3.5 whitespace-nowrap">
            <Subject id={`${id}-title`} text={title} found={found} room={room} className={cn(TITLE_UNDER_MENU, inkOf(isOpen))} />
            <TitleMenu />
            {scope === null ? null : <Beside id={`${id}-beside`} beside={{ text: scope, as: "words" }} found={found} />}
            <CommitMarks hash={commit.hash} />
            <RowFacts commit={commit} otherAuthor={otherAuthor} />
          </span>
        </div>
      </div>
    </ListLine>
  );
});

/** The rest of what a merge brought, read on a press; while the first are read it says so. */
export function RestRow({ index, top, height, tabIndex, count, hasFailed, isFirst, onPress, onFocus }: Pick<RowPlace, "index" | "top" | "height" | "tabIndex" | "onFocus"> & {
  count: number | null;
  hasFailed: boolean;
  isFirst: boolean;
  onPress: () => void;
}) {
  const t = useTranslations("atlasGit");
  return (
    <ListLine top={top} height={height} data-testid="git-merged-rest">
      <div className={cn(INSET, "rounded-b-card", isFirst && "rounded-t-card")}>
        <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("h-8 rounded-chip py-0 pr-3.5 pl-3.5 text-body", TERTIARY, HOVER)}>
          <span role="status">{hasFailed ? t("history.broughtFailed") : count === null ? t("historyMoreBusy") : t("docHistoryMore", { count })}</span>
        </RowButton>
      </div>
    </ListLine>
  );
}
