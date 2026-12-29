import { useCallback, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownUp,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  Clock,
  FileText,
  Files,
  Hash,
  ListFilter,
  PinOff,
  Plus,
  Search,
  Star,
  Waypoints,
  X,
} from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useLocale, useTranslations } from "use-intl";
import type { VaultDoc, VaultManifest } from "@/entities/docs-vault";
import type { DocumentCollection } from "@/shared/lib/open-vault/validation-protocol";
import { ReviewQueueSection } from "./ReviewQueueSection";
import { AGENT_TOOL_LABELS, type AgentFilesUiModel } from "@/entities/agent-files";
import { useAdvancedMenu } from "../../lib/use-advanced-menu";
import {
  DocsVaultTree,
  DEFAULT_DOCS_TREE_GROUP,
  DEFAULT_DOCS_TREE_SORT,
  type DocsTreeGroup,
  type DocsTreeSearch,
  type DocsTreeSort,
} from "@/widgets/docs-vault";
import { useOntologyInsight, useOpenVaultRevisionState, useRecentNotes, type ToReviewCounts } from "@/features/vault-ontology";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { askOnSnapshot } from "@/shared/lib/open-vault/ask-on-snapshot";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { filterOpenVaultNames, isKeptAt } from "@/shared/lib/open-vault/tauri-open-vault";
import { useHeldAnswer, type HeldAnswerState } from "@/shared/lib/open-vault/use-held-answer";
import { DOCS_TREE_GROUPS, DOCS_TREE_SORTS } from "@/shared/lib/navigation/screen-searches";
import { resolveLocaleDisplayName } from "@/shared/lib/locale-text/locale-display-name";
import { cn } from "@/shared/lib/cn";
import { Chip, IconButton, RowButton, Surface, Tooltip, controlClass } from "@/shared/ui";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { areaRowClass } from "@/shared/ui/surfaces/area";
import { fieldClass } from '@/shared/ui/control-class';
import { useRovingRadioGroup } from "@/shared/lib/keyboard/use-roving-radio-group";

/**
 * The documents tree's search: Rust answers which documents of the open folder a query matches by
 * name, slug or path (`open_vault_name_filter`), and the last answer stays until the next one. An
 * empty field asks nothing; the tree is then the list without a search.
 */
function useDocumentNameFilter(query: string): HeldAnswerState<DocsTreeSearch> {
  const { insight } = useOntologyInsight();
  const revisionState = useOpenVaultRevisionState(insight);
  const folderScope = useVaultSessionIdentityScope();
  const trimmed = query.trim();
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const ask = useMemo(
    () =>
      revision === null || trimmed === ""
        ? null
        : async (): Promise<DocsTreeSearch> => {
            const { documents } = revision;
            const reply = await askOnSnapshot(revision, async (identity) => {
              const request = nextRequestNumber("documents-filter");
              const answered = await filterOpenVaultNames({ stamp: { ...identity, request }, list: "documents", query: trimmed });
              if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure("cancelled");
              return answered;
            });
            const keptSlugs = new Set<string>();
            documents.forEach((doc, position) => {
              if (isKeptAt(reply, position)) keptSlugs.add(doc.slug);
            });
            return { query: trimmed, keptSlugs };
          },
    [revision, trimmed],
  );
  const resendSnapshot = revisionState.status === "refused" ? revisionState.resendSnapshot : undefined;
  const beforeAskAgain = useCallback(() => resendSnapshot?.(), [resendSnapshot]);
  return useHeldAnswer({
    input: trimmed === "" ? null : trimmed,
    scope: folderScope,
    ask,
    refusal: revisionState.status === "refused" ? revisionState.code : null,
    beforeAskAgain,
  });
}

export interface DocsSidebarBodyProps {
  toReview: ToReviewCounts | null;
  /** Stands over every row of the list: the documents that left the folder with words never saved. */
  above?: ReactNode;
  pinnedSlugs: string[];
  recentSlugs: string[];
  selectedSlug: string | null;
  docsBySlug: Map<string, VaultDoc>;
  activeTag: string | null;
  manifest: VaultManifest;
  collection: DocumentCollection;
  collectionCounts: Record<DocumentCollection, number>;
  showCollectionChooser?: boolean;
  showCreateDocument?: boolean;
  visibleDocSlugs: Set<string>;
  onSelect: (slug: string) => void;
  onCollectionChange: (collection: DocumentCollection) => void;
  onTogglePin: (slug: string) => void;
  onTagSelect: (tag: string | null) => void;
  sort: DocsTreeSort;
  group: DocsTreeGroup;
  onSortChange: (sort: DocsTreeSort) => void;
  onGroupChange: (group: DocsTreeGroup) => void;
  onCreateNewDoc: () => void;
  canCreateNewDoc: boolean;
  agentFiles?: AgentFilesUiModel | null;
  toolsHost?: HTMLElement | null;
}

// A preview, not a second listing: more rows would add a scroller beside the tree.
const RECENTLY_CHANGED_STRIP_MAX = 5;

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <h3 className="flex-none px-3 pb-1.5 pt-3 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
      {children}
    </h3>
  );
}

/**
 * The consumer must choose which state a rail button reports; `Chip` forbids pairing the
 * visible `active` with `aria-pressed`, or a non-toggle reads as a toggle. Filter is a toggle,
 * order a menu button (`aria-expanded`), new document an action (none). Required, not optional.
 */
type RailButtonState =
  | { kind: "toggle"; pressed: boolean }
  | { kind: "disclosure"; expanded: boolean }
  | { kind: "action" };

function railStateAria(state: RailButtonState) {
  switch (state.kind) {
    case "toggle":
      return { "aria-pressed": state.pressed };
    case "disclosure":
      return { "aria-expanded": state.expanded, "aria-haspopup": "menu" as const };
    case "action":
      return {};
  }
}

function RailIconButton({
  icon,
  label,
  active,
  state,
  disabled = false,
  onClick,
  testId,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  state: RailButtonState;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <Tooltip content={label}>
      <IconButton
        label={label}
        size="lg"
        active={active}
        onClick={onClick}
        disabled={disabled}
        {...railStateAria(state)}
        data-testid={testId}
        className="size-[var(--chrome-tile-size)] flex-none hover:text-[color:var(--color-text-primary)]"
      >
        {icon}
      </IconButton>
    </Tooltip>
  );
}

function OrderOption({
  label,
  checked,
  onSelect,
  testId,
}: {
  label: string;
  checked: boolean;
  onSelect: () => void;
  testId: string;
}) {
  return (
    <RowButton
      size="sm"
      active={checked}
      role="menuitemradio"
      aria-checked={checked}
      data-testid={testId}
      onClick={onSelect}
      className="hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]"
    >
      <Check
        size={ICON_SIZE.sm}
        aria-hidden
        className={`flex-none ${checked ? "opacity-100" : "opacity-0"}`}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </RowButton>
  );
}

export function DocsSidebarBody({
  toReview,
  above,
  pinnedSlugs,
  recentSlugs,
  selectedSlug,
  docsBySlug,
  activeTag,
  manifest,
  collection,
  collectionCounts,
  showCollectionChooser = true,
  showCreateDocument = true,
  visibleDocSlugs,
  onSelect,
  onCollectionChange,
  onTogglePin,
  onTagSelect,
  onCreateNewDoc,
  canCreateNewDoc,
  sort,
  group,
  onSortChange,
  onGroupChange,
  agentFiles = null,
  toolsHost = null,
}: DocsSidebarBodyProps) {
  const t = useTranslations("vaultWidgets.parts.sidebar");
  const locale = useLocale();
  const tAgentFiles = useTranslations("agentFiles");
  const recentOthers = recentSlugs.filter((slug) => slug !== selectedSlug && docsBySlug.has(slug));
  const [treeQuery, setTreeQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  // Destructure at once: reading `.open` from the held object makes lint report a ref access
  // during render.
  const {
    open: orderMenuOpen,
    setOpen: setOrderMenuOpen,
    ref: orderMenuRef,
  } = useAdvancedMenu();
  const orderIsDefault =
    sort === DEFAULT_DOCS_TREE_SORT && group === DEFAULT_DOCS_TREE_GROUP;
  const orderSummary = `${t("orderMenuLabel")} · ${t(`orderSort.${sort}`)} · ${t(`orderGroup.${group}`)}`;
  const recentNotes = useRecentNotes();
  const recentlyChangedDocs = useMemo(
    () => (recentNotes ?? []).flatMap((slug) => (visibleDocSlugs.has(slug) ? docsBySlug.get(slug) ?? [] : [])),
    [recentNotes, docsBySlug, visibleDocSlugs],
  );
  const [recentlyChangedOpen, setRecentlyChangedOpen] = useState(false);
  const isSearching = treeQuery.trim() !== "";
  const treeSearch = useDocumentNameFilter(treeQuery);
  const searchFailure = treeSearch.held?.status === "failed" ? treeSearch.held : null;
  // Until a search is answered, and after it fails, the tree is the list without a search.
  const answeredSearch = treeSearch.held?.status === "answered" ? treeSearch.held.value : null;
  // Stable Set: the tree calls `.has()` per node, and a fresh Set would invalidate its memos.
  const activeTagSlugs = useMemo(
    () =>
      activeTag ? new Set(manifest.tags[activeTag] ?? []) : undefined,
    [activeTag, manifest.tags],
  );
  const tagEntries = useMemo(
    () =>
      Object.entries(manifest.tags).sort((a, b) => b[1].length - a[1].length),
    [manifest.tags],
  );
  const visibleTagEntries = useMemo(() => {
    if (
      activeTag &&
      tagEntries.every(([tag]) => tag !== activeTag)
    ) {
      return tagEntries.slice(0, 12);
    }
    return tagEntries
      .filter(([tag], index) => index < 12 || tag === activeTag)
      .sort((a, b) => {
        if (a[0] === activeTag) return -1;
        if (b[0] === activeTag) return 1;
        return b[1].length - a[1].length;
      });
  }, [activeTag, tagEntries]);
  const queryMatchCount = useMemo(() => {
    if (!answeredSearch) return manifest.docs.length;
    return manifest.docs.filter((doc) =>
      visibleDocSlugs.has(doc.slug) &&
      (!activeTagSlugs || activeTagSlugs.has(doc.slug)) &&
      answeredSearch.keptSlugs.has(doc.slug),
    ).length;
  }, [manifest.docs, answeredSearch, visibleDocSlugs, activeTagSlugs]);
  // The count's place carries the named wait; it is empty before the first answer and after a failure.
  const countText = treeSearch.waitNamed
    ? t("treeSearching")
    : answeredSearch
      ? t("treeSearchCount", { count: queryMatchCount })
      : null;
  const countSlot = treeSearch.waitNamed ? (
    <span data-testid="docs-tree-filter-pending">{countText}</span>
  ) : (
    countText
  );
  const collectionOptions: DocumentCollection[] = ["all", "guides", "ontology"];

  // Exclusive single selection, so `radiogroup` rather than `tablist` (see below). The container
  // stays local: its well, spacing, `Chip` items and tooltip fit neither primitive container.
  const collectionGroup = useRovingRadioGroup({
    value: collection,
    values: collectionOptions,
    onChange: onCollectionChange,
  });
  const collectionIcons: Record<DocumentCollection, ReactNode> = {
    all: <Files size={ICON_SIZE.md} className="flex-none" aria-hidden />,
    guides: <BookOpen size={ICON_SIZE.md} className="flex-none" aria-hidden />,
    ontology: <Waypoints size={ICON_SIZE.md} className="flex-none" aria-hidden />,
  };
  const searchExpanded = searchOpen || Boolean(treeQuery);
  const treeTools = (
    <div data-testid="docs-sidebar-tree-tools" className="ml-auto flex flex-none items-center">
      <RailIconButton
        testId="docs-sidebar-search-toggle"
        // A funnel, not a magnifier: ⌘K global search already uses the magnifier.
        icon={<ListFilter size={ICON_SIZE.lg} aria-hidden />}
        label={t("searchLabel")}
        active={searchExpanded}
        state={{ kind: "toggle", pressed: searchExpanded }}
        onClick={() => {
          if (searchExpanded) {
            setTreeQuery("");
            setSearchOpen(false);
          } else {
            setSearchOpen(true);
          }
        }}
      />
      <div ref={orderMenuRef} className="relative flex-none">
        <RailIconButton
          testId="docs-sidebar-order-toggle"
          icon={<ArrowDownUp size={ICON_SIZE.lg} aria-hidden />}
          label={orderSummary}
          active={orderMenuOpen || !orderIsDefault}
          state={{ kind: "disclosure", expanded: orderMenuOpen }}
          onClick={() => setOrderMenuOpen((open) => !open)}
        />
        <Surface
            open={orderMenuOpen}
            origin="top right"
            role="menu"
            aria-label={t("orderMenuLabel")}
            data-testid="docs-sidebar-order-menu"
          // Anchored right: at the sidebar edge a `left-0` menu overflows. Grows from the nearest edge.
            className="absolute right-0 top-[calc(100%+6px)] z-50 w-48 rounded-[var(--chrome-radius-inner)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-2 shadow-[var(--chrome-shadow)]"
          >
            <p className="px-1.5 pb-1 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
              {t("orderSortHeader")}
            </p>
            {DOCS_TREE_SORTS.map((option) => (
              <OrderOption
                key={option}
                testId={`docs-sidebar-order-sort-${option}`}
                label={t(`orderSort.${option}`)}
                checked={sort === option}
                onSelect={() => {
                  onSortChange(option);
                  setOrderMenuOpen(false);
                }}
              />
            ))}
            <p className="mt-1 border-t border-[color:var(--color-border-soft)] px-1.5 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
              {t("orderGroupHeader")}
            </p>
            {DOCS_TREE_GROUPS.map((option) => (
              <OrderOption
                key={option}
                testId={`docs-sidebar-order-group-${option}`}
                label={t(`orderGroup.${option}`)}
                checked={group === option}
                onSelect={() => {
                  onGroupChange(option);
                  setOrderMenuOpen(false);
                }}
              />
            ))}
        </Surface>
      </div>
      {showCreateDocument ? (
        <RailIconButton
          testId="docs-sidebar-new-doc"
          icon={<Plus size={ICON_SIZE.lg} aria-hidden />}
          label={canCreateNewDoc ? t("newDocButtonLabel") : t("newDocDisabledHint")}
          active={false}
          state={{ kind: "action" }}
          onClick={onCreateNewDoc}
        />
      ) : null}
    </div>
  );
  const toolsInHeader = Boolean(toolsHost) && !showCollectionChooser;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Not `role="tablist"`: the row also holds non-tab buttons, which axe
         reports as an `aria-required-children` violation (WCAG 4.1.2). Same reasoning as `DocsVaultTabStrip`. */}
      {/* A container: labels appear from a 320px row (`@min-[320px]`); at the
         280px pane width a label pushes the `+` past the pane border. */}
      {toolsInHeader && toolsHost ? createPortal(treeTools, toolsHost) : (
      <div
        data-testid="docs-sidebar-head-row"
        className="@container/docs-head flex flex-none items-center gap-2 border-b border-[color:var(--color-overlay-2)] px-2 py-2"
      >
        {showCollectionChooser ? (
          <div
            {...collectionGroup.groupProps}
            aria-label={t("collectionAriaLabel")}
            // `min-w-0` lets a longer future label truncate inside the chip instead of pushing controls out.
            className="flex min-w-0 items-center gap-0.5 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] p-0.5"
          >
            {collectionOptions.map((option, index) => {
              const isActive = collection === option;
              const tooltip = t(`collection.${option}.tooltip`, {
                count: collectionCounts[option],
              });
              return (
                <Tooltip key={option} content={tooltip}>
                  <Chip
                    {...collectionGroup.itemProps(index)}
                    data-testid={`docs-sidebar-collection-${option}`}
                    aria-label={tooltip}
                    active={isActive}
                    tone={isActive ? "strong" : "muted"}
                    className={
                      isActive
                        ? "min-w-0 hover:text-[color:var(--color-text-primary)]"
                        : "min-w-0 flex-none hover:text-[color:var(--color-text-primary)]"
                    }
                  >
                    {collectionIcons[option]}
                    {/* The row's widest state needs 301.3px; 320 adds the next gap step so a label never
                        appears with nowhere to go. `hidden` is the base, so the narrow case needs no override. */}
                    {isActive ? (
                      <span className="hidden min-w-0 truncate @min-[320px]/docs-head:inline">
                        {t(`collection.${option}.label`)}
                      </span>
                    ) : null}
                  </Chip>
                </Tooltip>
              );
            })}
          </div>
        ) : null}
        {treeTools}
      </div>
      )}
      {isSearching && activeTag ? (
        <p className="flex-none px-3 pt-1.5 text-caption text-[color:var(--color-text-quaternary)]">
          {countSlot ?? "\u00a0"}
        </p>
      ) : null}
      {searchExpanded ? (
        <label className="mx-3 mt-1.5 flex h-8 flex-none items-center gap-2 rounded-chip border border-[color:var(--color-overlay-2)] bg-[color:var(--color-overlay-1)] px-2 text-[color:var(--color-text-quaternary)] focus-within:border-[color:var(--color-indigo-focus-ring)] focus-within:text-[color:var(--color-text-secondary)]">
          <Search size={ICON_SIZE.sm} aria-hidden />
          <span className="sr-only">{t("searchLabel")}</span>
          <input
            value={treeQuery}
            onChange={(event) => setTreeQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
            autoFocus
            className={fieldClass({ frame: "bare", className: "min-w-0 flex-1" })}
            type="text"
            autoComplete="off"
          />
          {treeQuery ? (
            <IconButton
              label={t("clearSearch")}
              size="sm"
              tone="muted"
              onClick={() => setTreeQuery("")}
              className="hover:text-[color:var(--color-text-primary)]"
            >
              <X size={ICON_SIZE.sm} aria-hidden />
            </IconButton>
          ) : null}
        </label>
      ) : null}
      {isSearching && searchFailure ? (
        <div data-testid="docs-tree-filter-failed" data-code={searchFailure.code} className="mx-3 mt-2 flex flex-none flex-col items-start gap-1.5 text-label text-[color:var(--color-text-secondary)]">
          <p>{t("treeSearchFailed")}</p>
          <button
            type="button"
            data-testid="docs-tree-filter-again"
            onClick={treeSearch.askAgain}
            className={controlClass({ shape: "pill", size: "sm", tone: "secondary" })}
          >
            {t("treeSearchAgain")}
          </button>
        </div>
      ) : null}
      {/* The one live region: the failure, the named wait, then the answered count. */}
      <p role="status" data-testid="docs-tree-filter-status" className="sr-only">
        {!isSearching ? "" : searchFailure ? t("treeSearchFailed") : (countText ?? "")}
      </p>
      {(activeTag || isSearching) ? (
        <div className="mx-3 mt-2 flex flex-none items-center justify-between gap-2 rounded-micro border border-[color:var(--color-indigo-line-a22)] bg-[color:var(--color-indigo-a06)] px-2 py-1 text-label text-[color:var(--color-indigo-pale-a90)]">
          <span className="truncate">
            {activeTag ? t("activeTagSummary", { tag: activeTag }) : (countSlot ?? "\u00a0")}
          </span>
          <button
            type="button"
            onClick={() => {
              setTreeQuery("");
              onTagSelect(null);
            }}
            className={controlClass({ shape: "link", className: "flex-none rounded-chip px-1.5 py-0.5 hover:text-[color:var(--color-text-primary)]" })}
          >
            {t("clearFilter")}
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {above}
        <ReviewQueueSection toReview={toReview} t={t} />
        {/* Drawn before Git has answered and with nothing to list, so the tree below never moves when dates arrive. */}
        {docsBySlug.size > 0 ? (
          <section className="flex-none border-b border-[color:var(--color-border-soft)] pb-1">
            <button
              type="button"
              onClick={() => setRecentlyChangedOpen((open) => !open)}
              aria-expanded={recentlyChangedOpen && recentlyChangedDocs.length > 0}
              aria-busy={recentNotes === null}
              disabled={recentlyChangedDocs.length === 0}
              data-testid="docs-sidebar-recently-changed-toggle"
              className={controlClass({ shape: "row", stacked: true, className: "gap-1.5 px-3 pb-1.5 pt-3 hover:text-[color:var(--color-text-secondary)]" })}
            >
              <Clock size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-quaternary)]" aria-hidden />
              <span className="flex-1 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
                {t("recentlyChangedHeader", { count: recentNotes === null ? "…" : recentlyChangedDocs.length })}
              </span>
              <ChevronDown
                size={ICON_SIZE.sm}
                aria-hidden
                className={`flex-none text-[color:var(--color-text-quaternary)] transition-transform ${recentlyChangedOpen ? "rotate-180" : ""}`}
              />
            </button>
            {recentlyChangedOpen && recentlyChangedDocs.length > 0 ? (
              <>
                <ul
                  data-testid="docs-sidebar-recently-changed-list"
                  className="flex flex-col gap-0.5 pl-2"
                >
                  {recentlyChangedDocs
                    .slice(0, RECENTLY_CHANGED_STRIP_MAX)
                    .map((doc) => {
                      const active = selectedSlug === doc.slug;
                      return (
                        <li key={doc.slug}>
                          <RowButton
                            active={active}
                            onClick={() => onSelect(doc.slug)}
                            className={cn("group relative pl-1", areaRowClass(active), !active && "hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")}
                          >
                            <DocumentMark doc={doc} />
                            <span className="min-w-0 flex-1 truncate">
                              {resolveLocaleDisplayName(doc.frontmatter, locale, doc.title)}
                            </span>
                          </RowButton>
                        </li>
                      );
                    })}
                </ul>
                {recentlyChangedDocs.length > RECENTLY_CHANGED_STRIP_MAX ? (
                  <p className="px-3 pt-1 text-caption text-[color:var(--color-text-quaternary)]">
                    {t("recentlyChangedMore", {
                      count: recentlyChangedDocs.length - RECENTLY_CHANGED_STRIP_MAX,
                    })}
                  </p>
                ) : null}
              </>
            ) : null}
          </section>
        ) : null}

        {/* Only when the vault is the repo root: FSA cannot reach a parent folder, so a nested vault such as docs/ontology
           shows no group. Read-only. */}
        {agentFiles && agentFiles.records.length > 0 ? (
          <section
            data-testid="docs-sidebar-agent-files"
            className="flex-none border-b border-[color:var(--color-overlay-2)] pb-1"
          >
            <div className="flex items-center gap-1.5 px-3 pb-1.5 pt-3" title={tAgentFiles("headerHint")}>
              <Bot size={ICON_SIZE.sm} className="flex-none text-[color:var(--color-text-quaternary)]" aria-hidden />
              <span className="flex-1 font-mono text-caption uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
                {tAgentFiles("header")}
              </span>
              {agentFiles.driftCount > 0 ? (
                <span
                  data-testid="docs-sidebar-agent-files-drift-count"
                  className="flex-none rounded-full border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] px-1.5 font-mono text-caption tabular-nums text-[color:var(--color-amber-source-a90)]"
                >
                  {tAgentFiles("driftCount", { count: agentFiles.driftCount })}
                </span>
              ) : null}
            </div>
            <ul aria-label={tAgentFiles("listAria")} className="flex flex-col gap-0.5 pl-2">
              {agentFiles.records.map((record) => {
                const active = selectedSlug === record.slug;
                const driftTitle = record.drift
                  .map((code) => tAgentFiles(`drift.${code}`))
                  .join("\n");
                return (
                  <li key={record.path}>
                    <RowButton
                      active={active}
                      onClick={() => onSelect(record.slug)}
                      title={driftTitle || undefined}
                      aria-current={active ? "true" : undefined}
                      className={cn("group relative pl-1", areaRowClass(active), !active && "hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")}
                    >
                      <FileText size={ICON_SIZE.sm} className="flex-none opacity-60" aria-hidden />
                      <span className="min-w-0 flex-1 truncate">{record.path}</span>
                      <span className={cn("flex-none font-mono text-caption", active ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-quaternary)]")}>
                        {record.tools.map((tool) => AGENT_TOOL_LABELS[tool] ?? tool).join(" · ")}
                      </span>
                      {record.drift.length > 0 ? (
                        <span
                          data-testid={`docs-sidebar-agent-file-drift-${record.slug}`}
                          className="flex-none rounded-micro border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] px-1 font-mono text-caption text-[color:var(--color-amber-source-a90)]"
                        >
                          {tAgentFiles("driftBadge")}
                        </span>
                      ) : null}
                    </RowButton>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {pinnedSlugs.length > 0 ? (
          <section className="flex-none border-b border-[color:var(--color-overlay-2)] pb-1">
            <SectionLabel>{t("pinnedHeader", { count: pinnedSlugs.length })}</SectionLabel>
            <ul className="flex max-h-[22vh] flex-col gap-0.5 overflow-auto pl-2">
              {pinnedSlugs.map((slug) => {
                const d = docsBySlug.get(slug);
                if (!d) return null;
                const active = selectedSlug === slug;
                return (
                  <li key={slug} className="group">
                    <div className="relative flex items-stretch pr-2.5">
                      <RowButton
                        active={active}
                        onClick={() => onSelect(slug)}
                        className={cn("min-w-0 flex-1 pr-7 pl-1", areaRowClass(active), !active && "hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")}
                      >
                        <Star
                          size={ICON_SIZE.sm}
                          className="flex-none text-[color:var(--color-amber-docs-a82)]"
                          aria-hidden
                          fill="currentColor"
                        />
                        <span className="truncate">
                          {resolveLocaleDisplayName(d.frontmatter, locale, d.title)}
                        </span>
                      </RowButton>
                      <Tooltip content={t("unpinTooltip")} withProvider={false}>
                        <IconButton
                          label={t("unpinTooltip")}
                          size="sm"
                          tone="muted"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePin(slug);
                          }}
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 [@media(hover:hover)]:opacity-0 transition-opacity hover:text-[color:var(--color-text-primary)] focus-visible:opacity-100 group-hover:opacity-100"
                        >
                          <PinOff size={ICON_SIZE.sm} aria-hidden />
                        </IconButton>
                      </Tooltip>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <section className="flex min-h-0 flex-1 flex-col">
          <DocsVaultTree
            tree={manifest.tree}
            selectedSlug={selectedSlug}
            onSelect={onSelect}
            search={isSearching ? answeredSearch : null}
            searchBehind={treeSearch.behind}
            sort={sort}
            group={group}
            activeTag={activeTag}
            activeTagSlugs={activeTagSlugs}
            visibleDocSlugs={visibleDocSlugs}
            docsBySlug={docsBySlug}
          />
        </section>

        {recentOthers.length > 0 ? (
          <section className="flex-none border-t border-[color:var(--color-overlay-2)] pb-2">
            <SectionLabel>{t("recentHeader", { count: recentOthers.length })}</SectionLabel>
            <ul className="flex max-h-[22vh] flex-col gap-0.5 overflow-auto pl-2">
              {recentOthers.map((slug) => {
                const d = docsBySlug.get(slug);
                if (!d) return null;
                return (
                  <li key={slug}>
                    <RowButton
                      onClick={() => onSelect(slug)}
                      className={cn("group relative pl-1", areaRowClass(false), "hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-primary)]")}
                    >
                      <DocumentMark doc={d} />
                      <span className="truncate">
                        {resolveLocaleDisplayName(d.frontmatter, locale, d.title)}
                      </span>
                    </RowButton>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>

      {tagEntries.length > 0 ? (
        <div className="flex-none border-t border-[color:var(--color-overlay-2)]">
          <details
            className="group"
            open={activeTag !== null ? true : undefined}
          >
            <summary className="flex list-none items-center gap-2 px-3 py-2 text-label text-[color:var(--color-text-quaternary)] transition-colors hover:bg-[color:var(--color-overlay-1)] hover:text-[color:var(--color-text-secondary)]">
              <Hash size={ICON_SIZE.sm} aria-hidden />
              <span className="font-[var(--font-weight-signature)]">{t("tagsHeader", { count: tagEntries.length })}</span>
              <ChevronDown
                size={ICON_SIZE.sm}
                aria-hidden
                className="ml-auto transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="flex max-h-[24vh] flex-wrap gap-1 overflow-auto px-3 pb-2">
              {visibleTagEntries.map(([tag, slugs]) => {
                const active = activeTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onTagSelect(active ? null : tag)}
                    aria-pressed={active}
                    className={controlClass({
                      shape: "pill",
                      active,
                      className:
                        "gap-1 hover:bg-[color:var(--color-indigo-line-a06)] hover:text-[color:var(--color-text-primary)]",
                    })}
                    title={t("tagTitle", { tag, count: slugs.length })}
                  >
                    {active ? <X size={ICON_SIZE.sm} aria-hidden /> : null}
                    {tag}
                    <span className="opacity-60">{slugs.length}</span>
                  </button>
                );
              })}
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
}

/** The kind of a row in a list that mixes kinds; the page mark for one the map never draws. */
function DocumentMark({ doc }: { doc: VaultDoc }) {
  const kind = doc.frontmatter?.kind;
  return <OntologyMapKindGlyph kind={typeof kind === "string" ? kind.trim() : ""} size={ICON_SIZE.sm} className="flex-none" />;
}
