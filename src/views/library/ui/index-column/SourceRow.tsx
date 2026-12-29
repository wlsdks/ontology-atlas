import type { useTranslations } from "use-intl";
import { FileText } from "lucide-react";

import { formatSourceBytes, sourceFolderOf, type LibrarySourceRow } from "@/entities/docs-vault";
import { passageLabelText } from "@/features/library";
import { cn } from "@/shared/lib/cn";
import { RowButton } from "@/shared/ui";
import { areaRowClass } from "@/shared/ui/surfaces/area";
import { controlClass } from "@/shared/ui/control-class";
import { MiddleCutName } from "@/shared/ui/middle-cut-name/middle-cut-name";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { WorkGlyph } from "@/shared/motion/status-glyphs/WorkGlyph";

import { captionWindow } from "../../lib/sources/caption-window";
import { sourceMarkOf } from "../../lib/sources/source-mark";
import type { SourceSearchState } from "../../lib/sources/use-source-search";
import type { SourceRowFolders } from "../../model/index-column/source-row-folders";
import { nameCarriesFormat } from "../../model/sources/source-name-format";
import { IndexGlyph } from "./IndexGlyph";
import { INDEX_ROW_INSET } from "./index-column-layout";

/** Of a name cut in its middle, the end that stays: its last letters and the extension. */
const NAME_END = 7;
/** A name this short is never cut into two pieces. */
const SHORT_NAME = 12;

type SourceSearchHit = NonNullable<ReturnType<SourceSearchState["hits"]["get"]>>;

/** One source in the Sources list, with the passage the search found under it when one matched. */
export function SourceRow({
  row,
  folders,
  rowIndex,
  active,
  hit,
  hitOpen,
  running,
  justAdded,
  isMarked,
  needle,
  tabIndex,
  onFocusRow,
  onOpen,
  onOpenHit,
  t,
}: {
  row: LibrarySourceRow;
  folders: SourceRowFolders;
  rowIndex: number;
  /** The reader is showing this source. */
  active: boolean;
  /** The first passage the search found in this file, when a search is typed. */
  hit: SourceSearchHit | undefined;
  /** The reader stands on exactly this hit's passage, not merely on the file. */
  hitOpen: boolean;
  /** The request in flight names this source: it shows running, then its check draws. */
  running: boolean;
  /** It came in with the last Add. */
  justAdded: boolean;
  /** Its state is drawn at its end; false where the screen beside it says the same. */
  isMarked: boolean;
  needle: string;
  tabIndex: number;
  onFocusRow: () => void;
  onOpen: () => void;
  onOpenHit: (anchor: string) => void;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  const wholeFolder = sourceFolderOf(row.path);
  const folder = folders.folderOf(row);
  const isNameShared = folder !== null && folders.isNameShared(row);
  const mark = sourceMarkOf(row);
  const stateLabel = row.state === "stale"
    ? t(mark === "rowChanged" ? "source.writeUp.behind" : "source.writeUp.unhashed")
    : t(`sources.state.${row.state}.label`);
  return (
    <li>
      <RowButton
        active={active}
        aria-current={active ? "true" : undefined}
        data-testid={`library-source-${row.path}`}
        data-row-index={rowIndex}
        tabIndex={tabIndex}
        onFocus={onFocusRow}
        onClick={onOpen}
        // The full name first: a 280px column truncates, and the row's hover text is the only place the rest of the name exists.
        title={`${row.name} · ${formatSourceBytes(row.bytes)}${wholeFolder ? ` · ${wholeFolder}` : ""}\n${row.isBlank ? t("sources.blankHint") : t(`sources.state.${row.state}.hint`, {
          pages: row.citedBy.join(", ") || t("sources.state.nobody"),
        })}`}
        hoverSurface="lift"
        hoverInk="strong"
        className={cn("group relative", INDEX_ROW_INSET, areaRowClass(active))}
      >
        <IndexGlyph><FileText size={ICON_SIZE.sm} className="opacity-60" aria-hidden /></IndexGlyph>
        <span className="sr-only">{row.name}</span>
        {/*
         * The name first: the folder wraps to a second line, which is not drawn, before a letter of the name is cut.
         * Beside a name two sources share it stays, since nothing else tells the rows apart.
         */}
        <span className={cn("flex h-lh min-w-0 flex-1 items-baseline gap-x-2 overflow-hidden", !isNameShared && "flex-wrap")}>
          <MiddleCutName path={row.path} keepEnd={NAME_END} wholeUpTo={SHORT_NAME} isSaidAround testId="library-source-name" className="max-w-full" />
          {folder ? (
            <span
              data-testid="library-source-folder"
              className={cn("truncate text-label text-[color:var(--color-text-tertiary)]", isNameShared ? "max-w-1/2 flex-none" : "min-w-12 flex-[1_1_3rem]")}
            >
              {folder}
            </span>
          ) : null}
        </span>
        {nameCarriesFormat(row.name, row.format) ? null : (
          <span
            data-testid="library-source-format"
            className={cn("flex-none font-mono text-caption tabular-nums", active ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-quaternary)]")}
          >
            {row.format ? row.format.toUpperCase() : t("sources.noFormat")}
          </span>
        )}
        {running && isMarked ? (
          <span data-testid={`library-source-running-${row.state === "compiled" ? "done" : "running"}`} className="flex flex-none items-center">
            <WorkGlyph phase={row.state === "compiled" ? "done" : "running"} size={ICON_SIZE.sm} />
            <span className="sr-only">{stateLabel}</span>
          </span>
        ) : (
          <>
            {isMarked && (justAdded || mark) ? (
              <span
                aria-hidden
                data-testid={justAdded ? "library-source-just-added" : `library-source-${row.state === "stale" ? "changed" : "no-page"}`}
                className={cn("flex-none text-label", justAdded ? "text-[color:var(--color-text-secondary)]" : "text-[color:var(--color-text-tertiary)]")}
              >
                {justAdded ? t("sources.rowJustAdded") : mark ? t(`sources.${mark}`) : null}
              </span>
            ) : null}
            {/* A row with a current page carries no mark; its state is in the title and for a screen reader. */}
            <span data-testid={`library-source-state-${row.state}`} className="sr-only">
              {justAdded ? `${t("sources.rowJustAdded")}, ${stateLabel}` : stateLabel}
            </span>
          </>
        )}
      </RowButton>
      {hit ? (
        // `text-label`, not `text-caption`: these are the document's own words (`.claude/rules/design.md`).
        <button
          type="button"
          data-testid={`library-source-hit-${row.path}`}
          // The address this press opens, readable without pressing it.
          data-anchor={hit.anchor}
          onClick={() => onOpenHit(hit.anchor)}
          title={hit.text}
          // `location`, not `page`: the pane is already the page; this says where inside it the reader stands.
          aria-current={hitOpen ? "location" : undefined}
          className={controlClass({
            shape: "row",
            size: "xs",
            tone: "secondary",
            hoverInk: "strong",
            hoverSurface: "lift",
            active: hitOpen,
            className: cn(INDEX_ROW_INSET, areaRowClass(false), "pl-9"),
          })}
        >
          {/* Only the address wears the accent link ink; tinting the quoted line would dress the file's own words as a control. */}
          <span className="flex-none font-mono text-caption tabular-nums text-[color:var(--color-indigo-accent)]">
            {passageLabelText(hit.label, hit.anchor, t)}
          </span>
          <span className="min-w-0 flex-1 truncate text-left">
            {captionWindow(hit.text, needle)}
          </span>
        </button>
      ) : null}
    </li>
  );
}
