import { TriangleAlert } from "lucide-react";
import { memo } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { Checkbox, RowButton } from "@/shared/ui";
import { GIT_ROW_OPEN } from "@/shared/ui/tokens/git-frame";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { hasLinesToChoose } from "../../model/pane-file";
import { ListLine } from "../ListLine";
import { FileName } from "./FileName";
import { LineCounts } from "./LineCounts";
import { useRowWords } from "./use-row-words";

export interface FileRowProps {
  row: GitChangedRow;
  /** Its place among the rows, and how many there are, for a reader who hears only those near it. */
  index: number;
  count: number;
  top: number;
  height: number;
  /** The part of its folder that the heading over it does not say. */
  folder: string;
  /** What the reader calls a document whose file name does not say it. */
  documentName: string | null;
  isNameUnique: boolean;
  /** Off while no file can be chosen. */
  hasTick: boolean;
  ticked: boolean;
  late: boolean;
  stale: boolean;
  /** Beside a merge, where no file can be chosen: whether its commit takes this one, said at the row's end. */
  atFinish?: "goesIn" | "leftOut";
  /** It stands at the top of the lines beside the list. */
  isInView: boolean;
  /** It went with the person's act and fades where it stood. */
  isLeaving?: boolean;
  room: number;
  tabIndex: number;
  onTick?: (path: string, on: boolean) => void;
  onOpen: (index: number) => void;
  onRead: (index: number) => void;
  onFocus: (index: number) => void;
}

/** One changed file: its tick, name, what happened to it and its lines, 32 high whatever it says. */
export const FileRow = memo(function FileRow({
  row, index, count, top, height, folder, documentName, isNameUnique, hasTick, ticked, late, stale, atFinish, isInView, isLeaving = false, room, tabIndex, onTick, onOpen, onRead, onFocus,
}: FileRowProps) {
  const t = useTranslations("atlasGit");
  const canTick = hasTick && !row.noTick;
  const words = useRowWords()(row, { ticked, late, stale, atFinish: atFinish !== undefined });
  return (
    <ListLine
      top={top}
      height={height}
      aria-setsize={count}
      aria-posinset={index + 1}
      data-testid={isLeaving ? "git-file-row-leaving" : "git-file-row"}
      data-path={isLeaving ? undefined : row.path}
      data-line={isLeaving ? undefined : row.path}
      inert={isLeaving}
      aria-hidden={isLeaving || undefined}
      data-ticked={ticked || undefined}
      className={cn(
        "items-center",
        isInView ? cn(GIT_ROW_OPEN, "-right-5 -left-3.5 pr-0") : "-right-2.5 -left-3.5 rounded-card hover:bg-[color:var(--color-overlay-1)]",
        isLeaving && "pointer-events-none motion-safe:animate-[overlayFadeOut_var(--motion-fast)_var(--motion-ease)_both]",
      )}
    >
      {!canTick ? (
        <span aria-hidden className="flex w-10 shrink-0 pl-3.5">
          {row.change === "conflict" ? (
            <span className="flex w-4 justify-center text-[color:var(--color-status-warning)]">
              <TriangleAlert size={ICON_SIZE.md} />
            </span>
          ) : null}
        </span>
      ) : (
        <Checkbox
          tone="quiet"
          aria-label={t("files.tick", { name: row.path })}
          title={hasLinesToChoose(row) ? t("files.wholeFile") : undefined}
          checked={ticked}
          // The list is one stop: Space on the row ticks it.
          tabIndex={-1}
          onChange={(event) => onTick?.(row.path, event.target.checked)}
          className="h-8 w-10 shrink-0 pl-3.5"
        />
      )}
      <RowButton
        size="sm"
        data-row-index={index}
        tabIndex={tabIndex}
        aria-current={isInView ? "true" : undefined}
        onFocus={() => onFocus(index)}
        onClick={() => onOpen(index)}
        onKeyDown={(event) => {
          if (isImeComposing(event)) return;
          if (event.key === "Enter") onRead(index);
          else if (event.key === " " && canTick) onTick?.(row.path, !ticked);
          else if (event.key !== " ") return;
          event.preventDefault();
        }}
        className={cn("h-8 min-h-0 min-w-0 flex-1 gap-4 py-0 pl-0", isInView ? "pr-5" : "pr-2.5")}
      >
        <FileName path={row.path} folder={folder} documentName={documentName} isNameUnique={isNameUnique} isStrong={ticked || row.change === "conflict"} room={room} reason={words.reason} shortReason={words.shortReason} warns={stale} />
        <span className={cn("flex shrink-0 items-baseline gap-4", words.instead?.whole && "max-w-1/2")}>
          {words.happened ? <span className={cn("text-label text-[color:var(--color-text-tertiary)]", words.reason !== null && "@max-[1036px]/git:sr-only")}>{words.happened}</span> : null}
          {words.instead !== null ? (
            <span title={words.instead.whole} className="flex min-w-0 items-baseline text-label whitespace-pre text-[color:var(--color-text-tertiary)] tabular-nums">
              {words.instead.words}
            </span>
          ) : row.noTick ? null : (
            <LineCounts added={row.added} removed={row.removed} quiet={!ticked} className="text-label" />
          )}
          {atFinish ? <span className="text-label text-[color:var(--color-text-secondary)]">{t(`merge.${atFinish}`)}</span> : null}
        </span>
      </RowButton>
    </ListLine>
  );
});
