import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ChevronLeft, FileText, Plus, Search, X } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";
import { Link } from '@/shared/ui/routing/link';
import { controlClass, IconButton } from "@/shared/ui";
import { TabBar } from "@/shared/ui/controls/tab-bar";
import {
  countMatchedTreeNodes,
  filterTreeByMatches,
  filterTreeByNodeIds,
  type DomainCensusRow,
  type OntologyTreeBuildResult,
  type OntologyTreeNode,
} from "@/entities/knowledge-graph";
import { FirstRunStarterModule } from "@/features/first-run-starter";
import { closedAncestorHolding } from "../lib/selection-path";
import { useIndexRootWindow } from "../lib/use-index-root-window";
import { useMadeRowInView, type MadeConcept } from "../lib/use-made-row-in-view";
import {
  flattenVisibleRowIds,
  isRovingNavKey,
  nextRovingId,
  resolveActiveRowId,
  sidewaysRowId,
} from "../lib/roving-tabindex";
import { useConceptNameFilter } from "../model/use-concept-name-filter";
import { IndexSearchSlot } from "./IndexSearchSlot";
import type { IndexAddConcept } from "./TopologyIndexAddRow";
import { type IndexAddLabels, TopologyIndexTreeRow } from "./TopologyIndexTreeRow";
import { fieldClass } from '@/shared/ui/control-class';
import { docsVaultAddress } from "@/entities/docs-vault";

const NO_ROOTS: OntologyTreeNode[] = [];

export type IndexLens = "all" | "recent";

const WINDOW_CHIP_VALUES = ["auto", 1, 7, 30] as const;
type RecentWindow = (typeof WINDOW_CHIP_VALUES)[number];

/**
 * Above this many concepts the map counts as built and the make-a-map-from-code door steps aside,
 * since it would read as starting over; the unbound-source row still offers the connect path. Set
 * above the starter vault's seed count; it does not judge quality.
 */
const UNBUILT_MAP_CONCEPT_CEILING = 8;

const TIDY_ROW_CLASS = controlClass({
  shape: "row",
  size: "sm",
  className:
    "w-full text-left border-transparent hover:bg-[color:var(--map-panel-row-hover)]",
});

interface TopologyIndexPanelLabels {
  label: string;
  fold: string;
  foldAria: string;
  searchPlaceholder: string;
  searchMatches: string;
  censusConcepts: string;
  censusRelations: string;
  censusDomains: string;
  sourceDocumentsReading?: string;
  holdsSelection: string;
  capabilitiesShort: string;
  elementsShort: string;
  subcountsTitle?: string;
  freshTitle: string;
  domainCountTitle: string;
  subtotalTitle?: string;
  emptyHint: string;
  segmentAll: string;
  segmentRecent: string;
  segmentRecentAria: string;
  recentEmptyHint: string;
  /** Spotlight window preset chips (while the lens is active) — the chip row renders only when all of them are supplied. */
  windowChipAuto?: string;
  windowChip1?: string;
  windowChip7?: string;
  windowChip30?: string;
  windowChipsAria?: string;
  agentBadge: string;
  brokenDocsLabel: string;
  /** Marks a concept others name and no document describes. */
  nameOnly?: string;
  brokenDocsAction: string;
  brokenDocsHide: string;
  /** Set when the folder has more of them than are named here. */
  brokenDocsMore?: string;
  tidyHeading: string;
  /** Says the map inside the picked project was opened, so the substitution is never silent. */
  openedInsideLabel: string;
  openedInsideDismiss: string;
  /** A quiet hint that element rows are absent in plain mode; renders only with `plainMode`. */
  plainHint?: string;
  createConcept?: string;
  add?: IndexAddLabels;
}

export interface TopologyIndexPanelProps {
  /** `null` until the concepts have been listed: the panel stands with its rows still to come. */
  treeResult: OntologyTreeBuildResult | null;
  totalConcepts: number;
  totalRelations: number;
  domainCount: number;
  changedSlugs: ReadonlySet<string>;
  agentNotes?: ReadonlyMap<string, string>;
  selectedId: string | null;
  /** The concept the person just made, whose row is brought into view once it is chosen. */
  made?: MadeConcept | null;
  onSelect: (nodeId: string) => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  onCollapse: () => void;
  onEnablePlainMode?: () => void;
  labels: TopologyIndexPanelLabels;
  className?: string;
  /**
   * The recently-changed lens (`useAdaptiveRecentChanges`); `filterTreeByNodeIds` keeps these ids
   * plus their ancestor paths, like `filterTreeByQuery`. Omitted, no segmented control renders.
   */
  recentChanges?: {
    ids: ReadonlySet<string>;
    agentAttributedNodeId: string | null;
  } | null;
  /** Every document with an error counted, and the first of them named. */
  brokenDocs?: { count: number; documents: readonly { slug: string; title?: string }[] };
  /**
   * The node id of a project with no code folder bound, for the first-run door only; the project's
   * own panel carries the remedy.
   */
  unboundProjectNodeId?: string | null;
  /** The vault holds no project node at all — distinct from "every project already has code bound". */
  noProjectsYet?: boolean;
  openedInsidePickedFolder?: string | null;
  agentAvailable?: boolean;
  onDismissOpenedInside?: () => void;
  /**
   * What each domain and project holds, as Rust counts it for every surface; a row without one
   * shows how many rows it holds.
   */
  domainCensus?: ReadonlyMap<string, DomainCensusRow> | null;
  /**
   * Makes the lens controlled by one `?recent=` URL param shared with the map, so the two cannot
   * disagree; omitted, local state.
   */
  lens?: IndexLens;
  onLensChange?: (lens: IndexLens) => void;
  recentWindow?: RecentWindow;
  /** A preset chip click switches the window (applied immediately — no popup or confirmation, by contract). */
  onWindowChange?: (window: RecentWindow) => void;
  /**
   * Gate for plain mode's hint row; removing element rows is the caller's job
   * (`filterTreeExcludeKind`).
   */
  plainMode?: boolean;
  vaultLoaded?: boolean;
  /**
   * Basename of the folder being read; a basename because the File System Access API offers
   * nothing more. Shown only with `sourceLoadProgress`: at rest the rail names the folder.
   */
  sourceName?: string | null;
  sourceLoadProgress?: { read: number; total: number } | null;
  onCreateConcept?: () => void;
  onAddInGroup?: IndexAddConcept;
}

/**
 * INDEX: the left panel floating over the topology map with `--topology-index-*` tokens; `TopologyIndexTab`
 * is its collapsed form. Rust answers which concepts a search matches (`useConceptNameFilter`), and the
 * tree folds to them with `filterTreeByMatches`, as the realm ledger does.
 */
export function TopologyIndexPanel({
  searchQuery,
  onSearchQueryChange,
  treeResult,
  totalConcepts,
  totalRelations,
  domainCount,
  changedSlugs,
  agentNotes,
  selectedId,
  made = null,
  onSelect,
  onCollapse,
  labels,
  className,
  recentChanges = null,
  brokenDocs,
  unboundProjectNodeId = null,
  noProjectsYet = false,
  sourceName = null,
  sourceLoadProgress = null,
  openedInsidePickedFolder = null,
  agentAvailable = false,
  onDismissOpenedInside,
  onEnablePlainMode,
  domainCensus = null,
  lens: lensProp,
  onLensChange,
  recentWindow = "auto",
  onWindowChange,
  plainMode = false,
  vaultLoaded = true,
  onCreateConcept,
  onAddInGroup,
}: TopologyIndexPanelProps) {
  /*
   * Window chips take only the behaviour from the hook; their settled dimensions and panel-scoped
   * ink stay here.
   */
  const WINDOW_CHIP_LABELS = [
    labels.windowChipAuto,
    labels.windowChip1,
    labels.windowChip7,
    labels.windowChip30,
  ];
  const windowGroup = useRovingRadioGroup<RecentWindow>({
    value: recentWindow,
    values: WINDOW_CHIP_VALUES,
    onChange: (next) => onWindowChange?.(next),
  });

  const [localQuery, setLocalQuery] = useState("");
  const query = searchQuery ?? localQuery;
  const setQuery = onSearchQueryChange ?? setLocalQuery;
  const roots = treeResult?.roots ?? NO_ROOTS;
  const rootIds = useMemo(() => roots.map((root) => root.node.id), [roots]);
  const rootIdsKey = rootIds.join("\u0000");
  const [treeOpenState, setTreeOpenState] = useState(() => ({
    rootIdsKey,
    knownRootIds: new Set(rootIds),
    openIds: new Set(rootIds),
  }));
  if (treeResult && treeOpenState.rootIdsKey !== rootIdsKey) {
    const nextOpenIds = new Set(treeOpenState.openIds);
    for (const id of rootIds) {
      if (!treeOpenState.knownRootIds.has(id)) nextOpenIds.add(id);
    }
    setTreeOpenState({
      rootIdsKey,
      knownRootIds: new Set(rootIds),
      openIds: nextOpenIds,
    });
  }
  // Only the person opens rows: a selection marks the closed row holding it instead.
  const openIds = treeOpenState.openIds;
  // The lens is controlled by `?recent=` with `lensProp`. A search looks inside it, so the tab, the
  // map and the rows always tell the same lens.
  const [lensLocal, setLensLocal] = useState<IndexLens>("all");
  const lens = lensProp ?? lensLocal;
  const setLens = (next: IndexLens) => {
    if (onLensChange) onLensChange(next);
    else setLensLocal(next);
  };
  const isFiltering = query.trim().length > 0;
  const search = useConceptNameFilter(query);
  // Until a search is answered, and after it fails, the tree is the list without a search.
  const matches = isFiltering && search.held?.status === "answered" ? search.held.value : null;
  const isSearchApplied = matches !== null;
  const lensActive = lens === "recent" && recentChanges !== null;
  const lensIds = lensActive ? recentChanges.ids : null;
  const matchedIds = useMemo(() => {
    if (!matches || !lensIds) return matches?.ids ?? null;
    return new Set([...matches.ids].filter((id) => lensIds.has(id)));
  }, [matches, lensIds]);
  const visibleRoots = useMemo(() => {
    if (matchedIds) return filterTreeByMatches(roots, matchedIds);
    if (lensIds) return filterTreeByNodeIds(roots, lensIds);
    return roots;
  }, [roots, matchedIds, lensIds]);
  const matchCount = useMemo(
    () => (matchedIds ? countMatchedTreeNodes(roots, matchedIds) : 0),
    [roots, matchedIds],
  );

  // Search and the lens show every narrowed row open; a toggle there would silently change the
  // open set the tree returns to.
  const toggleOpen = (nodeId: string) => {
    if (isSearchApplied || lensActive) return;
    setTreeOpenState((current) => {
      const next = new Set(current.openIds);
      if (next.has(nodeId)) next.delete(nodeId);
      else next.add(nodeId);
      return { ...current, openIds: next };
    });
  };
  const isOpen = (nodeId: string) => isSearchApplied || lensActive || openIds.has(nodeId);

  // Roving tabindex over the visible rows (the same `isOpen` as the auto-expansion); arrow keys are
  // handled on the tree container.
  // A tabIndex=-1 row still accepts focus(); it becomes the entry point on the next render.
  const [rootRange, rootListRef, focusRow, tabStopFor, showRow] = useIndexRootWindow(visibleRoots);
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const orderedRowIds = useMemo(
    () => flattenVisibleRowIds(visibleRoots, isOpen),
    // isOpen closes over openIds/isSearchApplied/lensActive — its sources are the deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleRoots, openIds, isSearchApplied, lensActive],
  );
  const selectionHolderId = useMemo(
    () => (selectedId ? closedAncestorHolding(visibleRoots, selectedId, isOpen) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleRoots, selectedId, openIds, isSearchApplied, lensActive],
  );
  const resolvedActiveRowId = resolveActiveRowId(orderedRowIds, activeRowId, selectionHolderId ?? selectedId);
  const tabStopRowId = tabStopFor(resolvedActiveRowId);

  // A row that leaves the tree while it holds focus hands focus to the tree's entry row.
  const treeRef = useRef<HTMLDivElement | null>(null);
  const treeHeldFocusRef = useRef(false);
  const madeRow = useMadeRowInView({ made, selectedId, rowId: selectionHolderId ?? selectedId, treeRef, showRow });
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (!tree || !treeHeldFocusRef.current || tree.contains(document.activeElement)) return;
    if (document.activeElement === document.body && resolvedActiveRowId) focusRow(resolvedActiveRowId);
  }, [visibleRoots, resolvedActiveRowId, focusRow]);

  const handleTreeKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const key = event.key;
    // A row that opened or closed its own branch has answered the arrow.
    if (event.defaultPrevented) return;
    const sideways = (event.target as HTMLElement).closest("[data-index-row]") ? sidewaysRowId(visibleRoots, isOpen, resolvedActiveRowId, key) : null;
    if (!isRovingNavKey(key) && sideways === null) return;
    event.preventDefault();
    const nextId = isRovingNavKey(key) ? nextRovingId(orderedRowIds, resolvedActiveRowId, key) : sideways;
    if (nextId === null) return;
    setActiveRowId(nextId);
    focusRow(nextId);
  };

  // Align the active row to wherever focus lands, so the entry point is the row focused last.
  const handleTreeFocus = (event: ReactFocusEvent<HTMLElement>) => {
    treeHeldFocusRef.current = true;
    const rowElement = (event.target as HTMLElement).closest?.("[data-index-row]") as HTMLElement | null;
    const id = rowElement?.dataset.indexRow;
    if (id && id !== activeRowId) setActiveRowId(id);
  };

  const tidyHeadingId = useId();
  const [brokenOpen, setBrokenOpen] = useState(false);
  const tabsId = useId();
  const activeTab = lensActive ? "recent" : "all";
  return (
    <aside
      aria-label={labels.label}
      data-testid="topology-index-panel"
      data-topology-camera-obstacle="side-panel"
      className={`flex max-h-full flex-col rounded-[var(--map-panel-radius)] border border-[color:var(--map-panel-border)] bg-[color:var(--map-panel-surface)] p-3 shadow-[var(--map-panel-shadow)] ${className ?? ""}`}
      style={{ width: "var(--topology-index-width)" }}
    >
      {/*
       * The get-started module: the card and INDEX are exclusive
       * states, so there is one scroll.
       */}
      <FirstRunStarterModule
        /*
         * Pass lens, not lensActive (which also needs an empty search and computed changes):
         * pressing the lens must collapse the card even with zero highlights.
         */
        lensActive={lens === "recent"}
        /* Selecting any node means the guidance card has done its job —
           see `FirstRunStarterModule`'s `nodeSelected` doc-block. */
        nodeSelected={selectedId !== null}
        /*
         * The make-a-map-from-code door is for any open vault with nothing pointing at real code,
         * not only people who never opened a folder.
         */
        mapUnbuilt={
          /*
           * `noProjectsYet` separates "no projects" from "every project bound",
           * since `unboundProjectNodeId` is null for both.
           */
          vaultLoaded &&
          treeResult !== null &&
          (unboundProjectNodeId !== null || noProjectsYet) &&
          totalConcepts <= UNBUILT_MAP_CONCEPT_CEILING
        }
        agentAvailable={agentAvailable}
        onEnablePlainMode={onEnablePlainMode}
        audiencePlain={plainMode}
      >
      <div className="-mx-2 mb-3 flex items-center gap-1">
      <button
        type="button"
        onClick={onCollapse}
        aria-expanded={true}
        aria-label={labels.foldAria}
        title={labels.fold}
        data-testid="topology-index-fold"
        className={controlClass({ shape: "row", className: "group min-w-0 flex-1 gap-1.5 rounded-[var(--chrome-radius-inner)] px-2 hover:bg-[color:var(--map-panel-row-hover)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] focus-visible:ring-inset" })}
      >
        <span className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--map-panel-text-primary)]">
          {labels.label}
        </span>
        {/* No visible count here; the terrain HUD shows it and the sr-only census stays. */}
        <span
          aria-hidden="true"
          // `size-5` keeps the row on its 36px ladder step (44 under a coarse pointer).
          className="ml-auto inline-flex size-5 shrink-0 items-center justify-center text-[color:var(--map-panel-text-quaternary)] transition-colors group-hover:text-[color:var(--map-panel-text-secondary)]"
        >
          <ChevronLeft size={ICON_SIZE.sm} aria-hidden="true" />
        </span>
      </button>
      {onCreateConcept && labels.createConcept ? (
        <IconButton
          label={labels.createConcept}
          size="lg"
          hoverInk="strong"
          onClick={onCreateConcept}
          data-testid="topology-index-create"
        >
          <Plus size={ICON_SIZE.sm} aria-hidden="true" />
        </IconButton>
      ) : null}
      </div>
      {sourceName && sourceLoadProgress ? (
        <p
          data-testid="topology-index-source"
          className="mb-3 flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--map-panel-text-quaternary)]"
        >
          <span
            className="min-w-0 truncate text-[color:var(--map-panel-text-tertiary)]"
            title={sourceName}
          >
            {sourceName}
          </span>
          <span aria-hidden>·</span>
          <span
            className="shrink-0 tabular-nums"
            data-vault-load-progress={`${sourceLoadProgress.read}/${sourceLoadProgress.total}`}
          >
            {labels.sourceDocumentsReading}
          </span>
        </p>
      ) : null}
      {treeResult ? (
        <p data-testid="topology-index-census" className="sr-only">
          {totalConcepts} {labels.censusConcepts} · {totalRelations} {labels.censusRelations} ·{" "}
          {domainCount} {labels.censusDomains}
        </p>
      ) : null}

      <div className="relative mb-3 shrink-0">
        <Search
          size={ICON_SIZE.sm}
          aria-hidden
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[color:var(--map-panel-text-quaternary)]"
        />
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Escape in INDEX search clears the query and stops the key, so the window's topology
            // Escape ladder does not also deselect; an empty field lets it bubble. The caret stays
            // in the field.
            if (event.key === "Escape" && query.length > 0) {
              event.preventDefault();
              event.stopPropagation();
              setQuery("");
            }
          }}
          placeholder={labels.searchPlaceholder}
          aria-label={labels.searchPlaceholder}
          name="topology-index-search"
          autoComplete="off"
          data-testid="topology-index-search"
          className={fieldClass({ size: "md", className: "w-full pl-7" })}
        />
      </div>

      {isFiltering ? (
        <IndexSearchSlot
          search={search}
          countText={`${labels.searchMatches}: ${matchCount}`}
          nothingMatched={visibleRoots.length === 0}
          emptyLabel={labels.emptyHint}
        />
      ) : null}

      {recentChanges ? (
        <div className="mb-3 shrink-0 border-b border-[color:var(--map-panel-zone-divider)]">
          <TabBar
            items={[
              { key: "all", label: labels.segmentAll, testId: "topology-index-segment-all" },
              { key: "recent", label: labels.segmentRecent, testId: "topology-index-segment-recent" },
            ]}
            placement="header"
            activeKey={activeTab}
            onSelect={(key) => setLens(key === "recent" ? "recent" : "all")}
            ariaLabel={labels.segmentRecentAria}
            idPrefix={tabsId}
          />
        </div>
      ) : null}

      {lensActive && onWindowChange && labels.windowChipAuto && labels.windowChip1 && labels.windowChip7 && labels.windowChip30 ? (
        <div
          {...windowGroup.groupProps}
          aria-label={labels.windowChipsAria ?? labels.segmentRecentAria}
          data-testid="topology-index-window-chips"
          /* No visible label for the chips; `aria-label` names them for screen readers. */
          className="mb-3 flex shrink-0 flex-wrap items-center gap-1.5"
        >
          {WINDOW_CHIP_VALUES.map((value, index) => (
            <button
              key={String(value)}
              {...windowGroup.itemProps(index)}
              type="button"
              data-testid={`topology-index-window-chip-${value}`}
              className={`inline-flex h-6 min-w-12 items-center justify-center rounded-[var(--chrome-radius-inner)] border text-label transition-colors [@media(pointer:coarse)]:h-[var(--touch-target-min)] ${
                recentWindow === value
                  ? "border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] text-[color:var(--map-panel-text-primary)]"
                  : "border-[color:var(--map-panel-border)] text-[color:var(--map-panel-text-tertiary)] hover:text-[color:var(--map-panel-text-primary)]"
              }`}
            >
              {WINDOW_CHIP_LABELS[index]}
            </button>
          ))}
        </div>
      ) : null}

      {plainMode && labels.plainHint ? (
        <p
          data-testid="topology-index-plain-hint"
          className="mb-2 shrink-0 text-label text-[color:var(--map-panel-text-quaternary)]"
        >
          {labels.plainHint}
        </p>
      ) : null}

      <div
        role={recentChanges ? "tabpanel" : undefined}
        id={recentChanges ? `${tabsId}-tabpanel-${activeTab}` : undefined}
        aria-labelledby={recentChanges ? `${tabsId}-tab-${activeTab}` : undefined}
        className="flex min-h-0 shrink flex-col"
      >
      <div
        ref={treeRef}
        role="tree"
        aria-label={labels.label}
        data-testid="topology-index-tree"
        data-answered-query={matches?.query}
        aria-busy={search.behind || treeResult === null}
        {...madeRow}
        onKeyDown={handleTreeKeyDown}
        onFocusCapture={handleTreeFocus}
        onBlurCapture={(event) => {
          // A removed row loses focus to nothing (`relatedTarget` null) and keeps the hand-over armed.
          const next = event.relatedTarget as Node | null;
          if (next && !event.currentTarget.contains(next)) treeHeldFocusRef.current = false;
        }}
        // min-h 24 keeps the tree from collapsing to 0 in a short window beside the first-run card.
        // The bottom padding is the fade's own height, so neither the last row nor one scrolled to is drawn faded.
        className="min-h-24 shrink scroll-pb-3 overflow-y-auto pb-3"
        style={{
          maskImage: "linear-gradient(to bottom, black calc(100% - 12px), transparent)",
          WebkitMaskImage: "linear-gradient(to bottom, black calc(100% - 12px), transparent)",
        }}
      >
        {treeResult === null ? null : visibleRoots.length === 0 ? (
          <p className="py-2 text-label text-[color:var(--map-panel-text-quaternary)]">
            {lensActive && !isSearchApplied ? labels.recentEmptyHint : labels.emptyHint}
          </p>
        ) : (
          <div
            ref={rootListRef}
            className="flex flex-col gap-px"
            style={{ paddingTop: rootRange.before, paddingBottom: rootRange.after }}
          >
            {visibleRoots.slice(rootRange.start, rootRange.end).map((root, offset) => (
              <div key={root.node.id} data-row-index={rootRange.start + offset}>
                <TopologyIndexTreeRow
                  entry={root}
                  depth={0}
                  position={rootRange.start + offset + 1}
                  setSize={visibleRoots.length}
                  isOpen={isOpen}
                  onToggleOpen={toggleOpen}
                  onSelect={onSelect}
                  selectedId={selectedId}
                  selectionHolderId={selectionHolderId}
                  activeRowId={tabStopRowId}
                  changedSlugs={changedSlugs}
                  agentNotes={agentNotes}
                  agentAttributedNodeId={recentChanges?.agentAttributedNodeId ?? null}
                  domainCensus={domainCensus}
                  query={matches?.query}
                  labels={labels}
                  onAddInGroup={isSearchApplied || lensActive ? undefined : onAddInGroup}
                  addLabels={labels.add}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      </div>

      {vaultLoaded && brokenDocs && brokenDocs.count > 0 ? (
        <section data-testid="topology-index-tidy" aria-labelledby={tidyHeadingId} className="mt-3 shrink-0 border-t border-[color:var(--map-panel-zone-divider)] pt-2">
          <p id={tidyHeadingId} className="sr-only">
            {labels.tidyHeading}
          </p>
          <button
            type="button"
            aria-expanded={brokenOpen}
            onClick={() => setBrokenOpen((open) => !open)}
            data-testid="topology-index-broken-docs"
            className={TIDY_ROW_CLASS}
          >
            <span className="min-w-0 flex-1 truncate text-[color:var(--map-panel-text-secondary)]">{labels.brokenDocsLabel}</span>
            <span className="shrink-0 text-[color:var(--color-indigo-text-strong)]">{brokenOpen ? labels.brokenDocsHide : labels.brokenDocsAction}</span>
          </button>
          {brokenOpen ? (
            <ul data-testid="topology-index-broken-docs-list" className="flex max-h-40 flex-col overflow-y-auto overscroll-contain">
              {brokenDocs.documents.map(({ slug, title }) => (
                <li key={slug}>
                  <Link {...docsVaultAddress({ slug })} title={slug} data-testid="topology-index-broken-doc" className={TIDY_ROW_CLASS}>
                    <FileText size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--map-panel-text-tertiary)]" />
                    <span className="min-w-0 truncate text-[color:var(--map-panel-text-secondary)]">{title ?? `${slug.split("/").pop()}.md`}</span>
                  </Link>
                </li>
              ))}
              {labels.brokenDocsMore ? (
                <li className="px-2 py-1 text-label text-[color:var(--map-panel-text-tertiary)]">{labels.brokenDocsMore}</li>
              ) : null}
            </ul>
          ) : null}
        </section>
      ) : null}

      {openedInsidePickedFolder ? (
        <div
          data-testid="topology-index-opened-inside"
          className="mt-2 flex shrink-0 items-start gap-1.5"
        >
          <p className="min-w-0 flex-1 break-keep text-caption leading-caption text-[color:var(--map-panel-text-tertiary)]">
            {labels.openedInsideLabel}
          </p>
          {onDismissOpenedInside ? (
            <button
              type="button"
              data-testid="topology-index-opened-inside-dismiss"
              onClick={onDismissOpenedInside}
              aria-label={labels.openedInsideDismiss}
              title={labels.openedInsideDismiss}
              className={controlClass({
                shape: "chip",
                size: "sm",
                scope: "panel",
                hoverInk: "strong",
                className: "touch-hit-expand shrink-0 border-transparent px-1",
              })}
            >
              <X size={ICON_SIZE.sm} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}



      </FirstRunStarterModule>
    </aside>
  );
}
