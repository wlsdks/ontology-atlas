import { memo, useId, type ReactNode } from "react";
import { ChevronDown, Tag } from "lucide-react";
import { useTranslations } from "use-intl";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";
import { cn } from "@/shared/lib/cn";
import { controlClass, RowButton } from "@/shared/ui";
import { badgeClass } from "@/shared/ui/badge-class";
import { pageRowClass } from "@/shared/ui/page-ground";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { canOpen, type LandedRow } from "../../lib/landed-rows";
import { readSubject } from "../../lib/read-subject";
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

/** The type a commit names first, and what of the project it touches. */
function CommitKindName({ kind, scope, found }: { kind: string | null; scope: string | null; found: string | null }) {
  if (kind === null) return null;
  return (
    <span className="min-w-0 truncate">
      <span className={SECONDARY}><Found text={kind} found={found} /></span>
      {scope === null ? null : <>(<Found text={scope} found={found} />)</>}
    </span>
  );
}

/** Where a remote's branch stands, or a tag. */
function Mark({ children, label }: { children: ReactNode; label: string }) {
  return (
    <span title={label} className={badgeClass({ className: cn("max-w-32 gap-1.5 border border-[color:var(--color-border-strong)] font-mono", SECONDARY) })}>
      {children}
    </span>
  );
}

/**
 * One commit of the branch: what it did, and under that its type, its pull request, its author where it is
 * another person, and how much it changed. A merge opens in place to the commits it brought.
 */
export const LandedCommitRow = memo(function LandedCommitRow({ commit, index, top, height, isOpen, tabIndex, room, found, author, date, files, upstream, isUnfolded, onOpen, onFocus, onToggle }: RowPlace & {
  commit: GitPastCommit;
  author: string | null;
  /** Said of what a search found; the day's heading says it otherwise. */
  date: string | null;
  /** `undefined` until they are counted. */
  files: number | undefined;
  /** The remote's branch, on the commit it stands on. */
  upstream: string | null;
  /** The commits it brought stand under it. */
  isUnfolded: boolean;
  onToggle: (merge: string, isOpen: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const { kind, scope, title, pullRequest } = readSubject(commit);
  const number = pullRequest ?? (commit.broughtBy ? readSubject({ subject: commit.broughtBy.subject, pullRequestTitle: "" }).pullRequest : null);
  const tag = commit.tags[0];
  const by = author === null ? null : <span className="max-w-32 min-w-0 truncate"><Found text={author} found={found} /></span>;
  const isFoundByAuthor = author !== null && found !== null && author.toLowerCase().includes(found.toLowerCase());
  return (
    <ListLine top={top} height={height} data-testid="git-commit-row" data-commit={commit.hash} className="-left-3 right-0">
      <div className={cn("relative h-full w-full min-w-0 rounded-card", pageRowClass(isOpen), !isOpen && cn("pr-2.5", HOVER), "py-1.5 pl-3")}>
        <RowButton
          data-row-index={index}
          tabIndex={tabIndex}
          aria-current={isOpen ? "true" : undefined}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-facts`}
          onFocus={() => onFocus(index)}
          onClick={() => onOpen(commit.hash)}
          className="absolute inset-0 rounded-[inherit]"
        />
        <div className="pointer-events-none relative">
          <div className="flex h-5 items-center">
            <Subject id={`${id}-title`} text={title} found={found} room={room} className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" />
          </div>
          <div className={cn("flex h-5 items-center gap-2.5 text-body whitespace-nowrap", TERTIARY)}>
            {/* The author stands on a line of their own, out of view, where the rest leaves no room. */}
            <span id={`${id}-facts`} className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 overflow-hidden">
              <span className="flex h-5 max-w-full min-w-0 items-center gap-2.5">
                <CommitKindName kind={kind} scope={scope} found={found} />
                {number === null ? null : <span className="shrink-0 tabular-nums">#{number}</span>}
                {upstream === null ? null : <Mark label={t("history.upstreamHere", { upstream })}><span className="truncate">{upstream}</span></Mark>}
                {tag === undefined ? null : (
                  <Mark label={commit.tags.join(", ")}>
                    <Tag aria-hidden size={ICON_SIZE.sm} className="shrink-0" />
                    <span className="truncate">{tag}</span>
                  </Mark>
                )}
                {isFoundByAuthor ? by : null}
              </span>
              {isFoundByAuthor ? null : by}
            </span>
            {date === null ? null : <span className="shrink-0 tabular-nums">{date}</span>}
            {canOpen(commit) ? (
              <button
                type="button"
                data-testid="git-merge-toggle"
                aria-expanded={isUnfolded}
                tabIndex={tabIndex}
                onFocus={() => onFocus(index)}
                onClick={() => onToggle(commit.hash, !isUnfolded)}
                className={controlClass({ shape: "link", tone: "secondary", hoverInk: "strong", className: "pointer-events-auto relative shrink-0 gap-0.5 text-body leading-body tabular-nums" })}
              >
                {t("history.brought", { count: commit.brought ?? 0 })}
                <ChevronDown aria-hidden size={ICON_SIZE.sm} className={cn("transition-transform", isUnfolded && "-rotate-180")} />
              </button>
            ) : null}
            {files === undefined ? null : <span className="min-w-16 shrink-0 text-right tabular-nums">{t("history.fileCount", { count: files })}</span>}
          </div>
        </div>
      </div>
    </ListLine>
  );
});

/** What stands under an opened merge, on one ground of its own. */
const INSET = "mr-2.5 min-w-0 flex-1 bg-[color:var(--color-panel)]";

/** One commit that a merge brought. */
export const MergedCommitRow = memo(function MergedCommitRow({ row, index, top, height, isOpen, tabIndex, room, found, onOpen, onFocus }: RowPlace & { row: LandedRow & { kind: "merged" } }) {
  const { commit, isFirst, isLast } = row;
  const { kind, scope, title } = readSubject(commit);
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
          className={cn("h-7 min-w-0 gap-3.5 py-0 pl-3.5 text-body", isOpen ? cn(pageRowClass(true), "rounded-l-chip") : cn("rounded-chip pr-2.5", HOVER))}
        >
          <Subject text={title} found={found} room={room} className={isOpen ? "text-[color:var(--color-text-primary)]" : SECONDARY} />
          <span className={cn("flex max-w-2/5 shrink-0", TERTIARY)}><CommitKindName kind={kind} scope={scope} found={found} /></span>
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
        <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("h-7 rounded-chip py-0 pr-2.5 pl-3.5 text-body", TERTIARY, HOVER)}>
          <span role="status">{hasFailed ? t("history.broughtFailed") : count === null ? t("historyMoreBusy") : t("docHistoryMore", { count })}</span>
        </RowButton>
      </div>
    </ListLine>
  );
}
