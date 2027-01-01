import { memo, useId } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";

import { canOpen } from "../../lib/landed-rows";
import { LANE_MIDDLE } from "../../lib/tree/lanes";
import { ListLine } from "../ListLine";
import { ROW_MENU_KEYS } from "../acts/RowMenuPress";
import { AFTER_LINES_IN_ROW, ROW_BOX, ROW_LINE } from "../row-place";
import { CommitLine, CommitSpots, describedBy, FoldPress, type CommitWords } from "./CommitLine";

interface RowPlace {
  index: number;
  top: number;
  height: number;
  tabIndex: number;
  onFocus: (index: number) => void;
}

/** Where a row that a merge brought stands among the others of it, on one ground under the merge. */
export interface Inset {
  isFirst: boolean;
  isLast: boolean;
}

const HOVER = "hover:bg-[color:var(--color-overlay-1)]";
const insetClass = ({ isFirst, isLast }: Inset) => cn("bg-[color:var(--color-overlay-1)]", isFirst && "rounded-t-card", isLast && "rounded-b-card");

/** One commit of the list. A merge opens in place to the commits it brought. */
export const CommitRow = memo(function CommitRow({ index, top, height, isOpen, tabIndex, isOwn = false, isUnfolded = false, inset, onOpen, onFocus, onToggle, ...words }: RowPlace & CommitWords & {
  isOpen: boolean;
  /** The default branch does not hold it yet. */
  isOwn?: boolean;
  /** The commits it brought stand under it. */
  isUnfolded?: boolean;
  /** `null` for a commit of the branch itself. */
  inset: Inset | null;
  onOpen: (hash: string) => void;
  onToggle: (merge: string, isOpen: boolean) => void;
}) {
  const t = useTranslations("atlasGit");
  const id = useId();
  const { commit } = words;
  return (
    <ListLine top={top} height={height} data-testid={inset === null ? "git-commit-row" : "git-merged-row"} data-commit={commit.hash} data-own={isOwn || undefined} className={ROW_LINE}>
      <div className={cn(ROW_BOX, inset !== null && insetClass(inset))}>
        <div className={cn("group relative pr-3.5 pl-(--git-row-out)", isOpen ? GIT_ROW_OPEN : cn("rounded-card", HOVER))}>
          <RowButton
            data-row-index={index}
            tabIndex={tabIndex}
            aria-current={isOpen ? "true" : undefined}
            aria-labelledby={`${id}-title`}
            aria-describedby={describedBy(id, words) || undefined}
            aria-keyshortcuts={ROW_MENU_KEYS}
            onFocus={() => onFocus(index)}
            onClick={() => onOpen(commit.hash)}
            className="absolute inset-0 rounded-[inherit]"
          >
            <CommitSpots commit={commit} mark={LANE_MIDDLE} />
          </RowButton>
          {inset === null && canOpen(commit) ? (
            <FoldPress testId="git-merge-toggle" label={t("history.brought", { count: commit.brought ?? 0 })} isOpen={isUnfolded} tabIndex={tabIndex} onFocus={() => onFocus(index)} onToggle={() => onToggle(commit.hash, !isUnfolded)} />
          ) : null}
          <CommitLine id={id} {...words} />
        </div>
      </div>
    </ListLine>
  );
});

/** The rest of what a merge brought, read on a press; while the first are read it says so. */
export function RestRow({ index, top, height, tabIndex, count, hasFailed, isFirst, onPress, onFocus }: RowPlace & {
  count: number | null;
  hasFailed: boolean;
  isFirst: boolean;
  onPress: () => void;
}) {
  const t = useTranslations("atlasGit");
  return (
    <ListLine top={top} height={height} data-testid="git-merged-rest" className={ROW_LINE}>
      <div className={cn(ROW_BOX, insetClass({ isFirst, isLast: true }))}>
        <RowButton size="sm" data-row-index={index} tabIndex={tabIndex} onFocus={() => onFocus(index)} onClick={onPress} className={cn("h-full min-h-0 rounded-card py-0 pr-3.5 text-body text-[color:var(--color-text-secondary)]", AFTER_LINES_IN_ROW, HOVER)}>
          <span role="status">{hasFailed ? t("history.broughtFailed") : count === null ? t("historyMoreBusy") : t("docHistoryMore", { count })}</span>
        </RowButton>
      </div>
    </ListLine>
  );
}
