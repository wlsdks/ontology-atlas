import { memo, useId } from "react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { controlClass, RowButton } from "@/shared/ui";
import { pageRowClass } from "@/shared/ui/page-ground";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { besideTitle, type BesideTitle } from "../../lib/beside-title";
import { canOpen, type LandedRow } from "../../lib/landed-rows";
import { mergedAlone, readSubject } from "../../lib/read-subject";
import { ListLine } from "../ListLine";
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
  const { text, isMark } = beside;
  return (
    <span
      id={id}
      title={label ?? text}
      className={cn("max-w-3/5 shrink-0 truncate", isMark ? cn("font-mono text-label", SECONDARY) : TERTIARY)}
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
  /** The default branch does not hold it yet: a merge among these only brought others in, and steps back. */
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
    <ListLine top={top} height={height} data-testid="git-commit-row" data-commit={commit.hash} data-own={isOwn || undefined} className="-left-4 right-0">
      <div className={cn("group relative flex w-full min-w-0 items-center gap-3.5 rounded-card pl-4 text-body", pageRowClass(isOpen), !isOpen && cn("pr-2.5", HOVER))}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={`${id}-title`}
          aria-describedby={beside === null ? undefined : `${id}-beside`}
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
              className: cn("absolute inset-y-0 left-0 z-1 w-6 justify-start pl-px", !isOpen && !isUnfolded && "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"),
            })}
          >
            <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "rotate-90")} />
          </button>
        ) : null}
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3.5 whitespace-nowrap">
          <Subject id={`${id}-title`} text={isFoundShort ? short : title} whole={title} found={found} room={room} className={isOwn && commit.merge && !isOpen ? TERTIARY : inkOf(isOpen)} />
          {beside === null ? null : <Beside id={`${id}-beside`} beside={beside} found={found} label={beside.text === upstream ? t("history.upstreamHere", { upstream }) : undefined} />}
        </span>
      </div>
    </ListLine>
  );
});

/** What stands under an opened merge, on one ground of its own. */
const INSET = "mr-2.5 min-w-0 flex-1 bg-[color:var(--color-overlay-1)]";

/** One commit that a merge brought. */
export const MergedCommitRow = memo(function MergedCommitRow({ row, index, top, height, isOpen, tabIndex, room, found, onOpen, onFocus }: RowPlace & { row: LandedRow & { kind: "merged" } }) {
  const { commit, isFirst, isLast } = row;
  const { scope, title } = readSubject(commit);
  return (
    <ListLine top={top} height={height} data-testid="git-merged-row" data-commit={commit.hash}>
      <div className={cn(INSET, isFirst && "rounded-t-card", isLast && "rounded-b-card", isOpen && "mr-0 rounded-r-none")}>
        <RowButton
          size="sm"
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className={cn("h-8 min-w-0 gap-3.5 py-0 pl-3.5 text-body", isOpen ? cn(pageRowClass(true), "rounded-l-chip") : cn("rounded-chip pr-2.5", HOVER))}
        >
          <Subject text={title} found={found} room={room} className={inkOf(isOpen)} />
          {scope === null ? null : <Beside beside={{ text: scope, isMark: false }} found={found} />}
        </RowButton>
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
        <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("h-8 rounded-chip py-0 pr-2.5 pl-3.5 text-body", TERTIARY, HOVER)}>
          <span role="status">{hasFailed ? t("history.broughtFailed") : count === null ? t("historyMoreBusy") : t("docHistoryMore", { count })}</span>
        </RowButton>
      </div>
    </ListLine>
  );
}
