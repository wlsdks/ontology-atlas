import { memo } from "react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import { Checkbox, RowButton } from "@/shared/ui";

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
  isNameUnique: boolean;
  ticked: boolean;
  late: boolean;
  stale: boolean;
  /** It stands at the top of the lines beside the list. */
  isInView: boolean;
  room: number;
  tabIndex: number;
  onTick: (path: string, on: boolean) => void;
  onOpen: (index: number) => void;
  onFocus: (index: number) => void;
}

/** One changed file: its tick, name, what happened to it and its lines, 28 high whatever it says. */
export const FileRow = memo(function FileRow({
  row, index, count, top, height, folder, isNameUnique, ticked, late, stale, isInView, room, tabIndex, onTick, onOpen, onFocus,
}: FileRowProps) {
  const t = useTranslations("atlasGit");
  const words = useRowWords()(row, { ticked, late, stale });
  return (
    <ListLine
      top={top}
      height={height}
      aria-setsize={count}
      aria-posinset={index + 1}
      data-testid="git-file-row"
      data-path={row.path}
      data-ticked={ticked || undefined}
      className={cn(
        "-inset-x-3 items-center rounded-chip hover:bg-[color:var(--color-overlay-1)]",
        isInView && "bg-[color:var(--color-elevated)] hover:bg-[color:var(--color-elevated)]",
      )}
    >
      {row.noTick ? (
        <span aria-hidden className="w-10 shrink-0 @max-[1036px]/git:w-9.5" />
      ) : (
        <Checkbox
          tone="quiet"
          aria-label={t("files.tick", { name: row.path })}
          checked={ticked}
          // The list is one stop: Space on the row ticks it.
          tabIndex={-1}
          onChange={(event) => onTick(row.path, event.target.checked)}
          className="h-7 w-10 shrink-0 pl-3 @max-[1036px]/git:w-9.5"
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
          if (event.key !== " ") return;
          event.preventDefault();
          if (!row.noTick) onTick(row.path, !ticked);
        }}
        className="h-7 min-w-0 flex-1 gap-4 py-0 pr-3 pl-0"
      >
        <FileName path={row.path} folder={folder} isNameUnique={isNameUnique} goesIn={ticked} room={room} reason={words.reason} warns={stale} />
        <span className="flex shrink-0 items-baseline gap-4">
          {words.happened ? <span className="text-label text-[color:var(--color-text-tertiary)]">{words.happened}</span> : null}
          {words.instead !== null ? (
            <span className="font-mono text-label text-[color:var(--color-text-tertiary)]">{words.instead}</span>
          ) : row.noTick ? null : (
            <LineCounts added={row.added} removed={row.removed} quiet={!ticked} className="text-label" />
          )}
        </span>
      </RowButton>
    </ListLine>
  );
});
