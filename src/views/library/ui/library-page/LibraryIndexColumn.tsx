import type { Dispatch, SetStateAction } from "react";
import { StrandedDocumentRows, useFollowMovedDocument } from "@/widgets/docs-vault";
import { useTranslations } from "use-intl";
import { useVaultSessionIdentityScope, type LocalVaultState } from "@/entities/vault-session";
import type { LibraryIndexSegment } from "@/shared/lib/preferences/library-preferences";
import { cn } from "@/shared/lib/cn";
import { useToast } from "@/shared/ui/toast/toast";
import { LibrarySection, type SourceGroupFilter } from "../index-column/LibrarySection";
import type { LibraryUiModel, TakeBackImport } from "@/features/library";
import { docsVaultAddress, type LibrarySourceRow, type StrandedDocument } from "@/entities/docs-vault";
import type { LibrarySelection } from "../../model/library-selection";
import { useOpenedGone } from "../../model/reader/use-opened-gone";
import type { useLibraryReader } from "../../model/reader/use-library-reader";
import type { useLibrarySources } from "../../model/sources/use-library-sources";
import type { useLibraryHome } from "../../model/home/use-library-home";
import type { useLibraryTurns } from "../../model/turns/use-library-turns";
import type { useLibraryIndexColumn } from "../../model/index-column/use-library-index-column";
import type { IndexHomeRow } from "../../model/index-column/index-home-row";

/** A one-shot reflow per fold: the rows slide out of view rather than the column vanishing in a frame. */
const INDEX_FOLD_TRANSITION = {
  transitionProperty: "width",
  transitionDuration: "var(--motion-settle)",
  transitionTimingFunction: "var(--motion-ease)",
} as const;
/** The rows fade with the slide, so no frame of a fold leaves half-cut rows readable at the edge. */
const INDEX_ROWS_FADE = { ...INDEX_FOLD_TRANSITION, transitionProperty: "opacity" } as const;

const addressOfPage = (slug: string) => docsVaultAddress({ slug });

export function LibraryIndexColumn({
  onSegmentChange, onAskInside, t, localVault, workVaultScope, handle, nativeVaultRootPath,
  searchHost,
  setSearchHost, runningSources, homeTellsSources, newAnswers, justAdded, importUndo, lintRunning, reportUnseen,
  choose, busy, model, openImport,
  reader, stranded, sources, home, turns, indexColumn, stateFilter, groupFilter,
}: {
  onSegmentChange: (segment: LibraryIndexSegment) => void;
  onAskInside: (question: string) => void;
  t: ReturnType<typeof useTranslations<"library">>;
  localVault: Pick<LocalVaultState, 'manifest' | 'partialTotal'>;
  workVaultScope: ReturnType<typeof useVaultSessionIdentityScope>;
  handle: FileSystemDirectoryHandle | null;
  nativeVaultRootPath: string | null;
  searchHost: HTMLDivElement | null;
  setSearchHost: Dispatch<SetStateAction<HTMLDivElement | null>>;
  /** Sources an agent is at. */
  runningSources: ReadonlySet<string>;
  /** The Sources home says how far each source is, so the rows do not. */
  homeTellsSources: boolean;
  newAnswers: ReadonlySet<string>;
  /** Sources that came in with the last Add. */
  justAdded: ReadonlySet<string>;
  /** Takes the last import back; null where there is none, or where the reader offers it. */
  importUndo: TakeBackImport | null;
  lintRunning: boolean;
  reportUnseen: boolean;
  choose: (next: LibrarySelection) => void;
  busy: boolean;
  model: LibraryUiModel;
  openImport: () => void;
  reader: ReturnType<typeof useLibraryReader>;
  /** The pages that left the folder while words never saved wait for them. */
  stranded: readonly StrandedDocument[];
  sources: ReturnType<typeof useLibrarySources>;
  home: ReturnType<typeof useLibraryHome>;
  turns: ReturnType<typeof useLibraryTurns>;
  indexColumn: ReturnType<typeof useLibraryIndexColumn>;
  /** The state the band's press narrows the Sources list to. */
  stateFilter: LibrarySourceRow["state"] | null;
  groupFilter: SourceGroupFilter | null;
}) {
  const { opened } = reader;
  const { sourceImportFeedback, handleAddFiles, handleFindDocuments } = sources;
  const { homeVisible } = home;
  const { handleNewPage, reportDoorCount, openFindings } = turns;
  useFollowMovedDocument({
    vaultScope: reader.draftScope,
    shown: reader.selectedWikiDoc?.slug ?? null,
    movedTo: reader.pageMovedTo,
    follow: (_from, slug) => choose({ kind: "wiki", slug }),
    onCannotFollow: reader.stayBehind,
  });
  useOpenedGone({
    opened,
    title: reader.selectedWikiDoc?.title ?? reader.selectedSource?.name ?? null,
    isHeld: reader.pageIsGone,
    reading: localVault.partialTotal > 0,
    onGone: () => choose(null),
    t,
    toast: useToast(),
  });
  const { indexSegment, indexFolded, foldMoves, indexScrollRef, indexEdge, handleIndexScroll } = indexColumn;
  const homeRow: IndexHomeRow = {
    label: indexSegment === "wiki" ? t("wikiIndex.views.findEvidence") : t("sources.overview"),
    active: homeVisible,
    onPress: () => choose(null),
  };
  const indexFade = "var(--tabbar-edge-fade)";
  const indexMask =
    indexEdge.top && indexEdge.bottom
      ? `linear-gradient(to bottom, transparent 0, black ${indexFade}, black calc(100% - ${indexFade}), transparent 100%)`
      : indexEdge.bottom
        ? `linear-gradient(to bottom, black calc(100% - ${indexFade}), transparent 100%)`
        : indexEdge.top
          ? `linear-gradient(to bottom, transparent 0, black ${indexFade})`
          : undefined;
  return (
    <aside
      data-testid="library-index"
      data-index-folded={indexFolded || undefined}
      aria-label={t("title")}
      // Folded, the column is out of reach as well as out of sight: its rows leave the tab order.
      inert={indexFolded}
      style={foldMoves ? INDEX_FOLD_TRANSITION : undefined}
      className={cn(
        "flex w-full min-w-0 min-h-0 flex-col overflow-hidden bg-[color:var(--color-panel)] flex-none border-[color:var(--color-border-soft)]",
        indexFolded ? "w-0" : "w-[var(--docs-list-width)] border-r",
      )}
    >
      {/* Held at the open column's width, so a fold slides the rows out of view instead of rewrapping them. */}
      <div
        style={foldMoves ? INDEX_ROWS_FADE : undefined}
        className={cn("flex min-h-0 w-full flex-1 flex-col min-w-[calc(var(--docs-list-width)-1px)]", indexFolded && "opacity-0")}
      >
        <div ref={setSearchHost} data-testid="library-search-host" className="min-w-0 flex-none px-3 pt-4" />
        <div
          data-testid="library-index-scroll"
          ref={indexScrollRef}
          onScroll={handleIndexScroll}
          style={indexMask ? { maskImage: indexMask, WebkitMaskImage: indexMask } : undefined}
          className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
        >
          {indexSegment === "wiki" ? <StrandedDocumentRows documents={stranded} selectedSlug={opened?.kind === "wiki" ? opened.slug : null} addressOf={addressOfPage} className="border-b-0 px-2 pt-1.5 pb-0" /> : null}
          <LibrarySection
            model={model}
            searchHost={searchHost}
            segment={indexSegment}
            onSegmentChange={onSegmentChange}
            selectedSlug={opened?.kind === "wiki" ? opened.slug : null}
            selectedSourcePath={opened?.kind === "source" ? opened.path : null}
            selectedSourceAnchor={
              opened?.kind === "source" ? opened.anchor ?? null : null
            }
            vaultScope={workVaultScope}
            vaultRootPath={nativeVaultRootPath}
            onSelect={(slug) => choose({ kind: "wiki", slug })}
            onOpenSource={(row, anchor) => choose({ kind: "source", path: row.path, anchor })}
            onAddFiles={handleAddFiles}
            addFilesFeedback={sourceImportFeedback}
            onFindDocuments={handleFindDocuments}
            onImportFromService={openImport}
            onNewPage={handle ? handleNewPage : null}
            findings={openFindings}
            readingCount={localVault.partialTotal > 0 ? model.wikiPages.length : null}
            report={{
              count: reportDoorCount ?? 0,
              open: opened?.kind === "report",
              onOpen: () => choose({ kind: "report" }),
              running: lintRunning,
              unseen: reportUnseen && opened?.kind !== "report",
            }}
            log={{ open: opened?.kind === "log", onOpen: () => choose({ kind: "log" }) }}
            home={homeRow}
            onAskInside={onAskInside}
            busy={busy}
            runningSources={runningSources}
            homeTellsSources={homeTellsSources}
            newAnswers={newAnswers}
            justAdded={justAdded}
            importUndo={importUndo}
            stateFilter={stateFilter}
            groupFilter={groupFilter}
            t={t}
          />
        </div>
      </div>
    </aside>
  );
}
