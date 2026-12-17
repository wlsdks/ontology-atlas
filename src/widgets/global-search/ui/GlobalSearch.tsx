import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { Command } from "cmdk";
import * as Dialog from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useReducedMotion } from "framer-motion";
import { Search } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useLocale, useTranslations } from "use-intl";
import { isGraphDrawnKind, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import { buildProjectChips } from "../lib/project-chips";
import { projectDisplayName, type Project } from "@/entities/project";
import { cn } from "@/shared/lib/cn";
import type { NodeKind } from "@/shared/lib/open-vault/open-vault-protocol";
import { CloseButton, controlClass, HighlightedText } from "@/shared/ui";
import { isPathLikeTitle, type OntologySearchPage } from "../lib/search-rows";
import { useConceptsByText } from "../model/use-concepts-by-text";
import { RECENT_INPUT, inputKeyOf, queryOfInput, useOntologySearchPage, type PaletteAnswer } from "../model/use-ontology-search-page";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { describeMatchReason, reasonLineClass } from "../lib/match-reason";
import { focusMapCanvasWhenReady, MAP_CANVAS_SURFACE_ROLE } from "@/shared/lib/map-canvas/focus-map-canvas";

/** The ontology's own kinds, each a filter chip: not project or document. */
const FILTER_KINDS = ["domain", "capability", "element", "unknown"] as const satisfies readonly NodeKind[];
type FilterKind = (typeof FILTER_KINDS)[number];

/**
 * How many rows each group draws. The heading says "shown / found" whenever this
 * binds, so the limit is visible rather than silently standing in for the answer.
 */
const RESULT_LIMIT = 20;

const EMPTY_CONCEPT_PAGE: OntologySearchPage = { results: [], total: 0, totalByKind: {} };
const EMPTY_PROJECT_PAGE = { results: [], total: 0 } as const;

function toggledSet<T>(set: ReadonlySet<T>, value: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

/** Keys that move the highlight: a row the person picks rather than the first one. */
const PICKING_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"]);

/** Outside the app no snapshot can be sent; a test or a caller without Rust passes its own state. */
const NO_RUNTIME: OpenVaultRevisionState = { status: "refused", code: "no-runtime", resendSnapshot: () => undefined };

type PlacedCopyKey =
  | "dialogAriaLabel"
  | "dialogTitle"
  | "dialogDescription"
  | "commandLabel"
  | "closeAriaLabel"
  | "emptyNoCorpus"
  | "emptyNoMatch"
  | "scopeFallback";

export interface GlobalSearchProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: readonly KnowledgeGraphNode[];
  onSelectNode: (node: KnowledgeGraphNode) => void;
  projects?: readonly Project[];
  onSelectProject?: (project: Project) => void;
  onSelectionFocus?: (keyboard: boolean) => void;
  /**
   * Opened on the map, where it may call itself "Search this map". Off by default, so other
   * surfaces name what they search; the Korean copy keeps the kind name out
   * (`user-facing-vocabulary.contract.test.ts`).
   */
  onMap?: boolean;
  /** Where Rust stands on `nodes`, which it ranks; refused or absent, the palette says it cannot search. */
  revisionState?: OpenVaultRevisionState;
  /** The open folder: a change drops the rows and a remembered Enter of the one before. */
  folderScope?: string;
  /** The open folder's path, whose index finds a concept by the words in its document; app only. */
  textSearchRoot?: string | null;
}

/**
 * Search palette for concepts and projects over one loaded scope, named in the footer. Rust ranks
 * both (`open_vault_search`, `open_vault_rank_projects`); the rows of the last answer stay until the
 * typed input is answered, and Enter pressed before that opens the answer's first row. cmdk only
 * displays and navigates (`shouldFilter={false}`). Item values are `<source>:<id>` to avoid collisions.
 */
export function GlobalSearch({
  open,
  onOpenChange,
  nodes,
  onSelectNode,
  projects,
  onSelectProject,
  onSelectionFocus,
  onMap = false,
  revisionState = NO_RUNTIME,
  folderScope = "",
  textSearchRoot = null,
}: GlobalSearchProps) {
  const t = useTranslations("searchWidgets.globalSearch");
  /*
   * Map wording lives under `onMap` with a same-key counterpart, so a test can prove none renders
   * off the map.
   */
  const placed = (key: PlacedCopyKey) => (onMap ? `onMap.${key}` : key);
  const kindLabel = useOntologyKindLabel();
  const reducedMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Capture the trigger in our own ref as well as Radix's, whichever path opened the dialog.
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const selectedResultRef = useRef(false);
  const keyboardInteractionRef = useRef(false);
  const contentRef = useRef<HTMLDivElement | null>(null);
  /*
   * Release focus as soon as `open` turns false so the next key reaches the page during the exit
   * motion; `onCloseAutoFocus` still decides where it lands.
   */
  useLayoutEffect(() => {
    if (open) return;
    const holder = document.activeElement;
    if (holder instanceof HTMLElement && contentRef.current?.contains(holder)) holder.blur();
  }, [open]);
  const [query, setQuery] = useState("");
  const [selectedKinds, setSelectedKinds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [selectedProjectIds, setSelectedProjectIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const toggleKind = useCallback((kind: FilterKind) => {
    setSelectedKinds((previous) => toggledSet(previous, kind));
  }, []);

  const toggleProjectId = useCallback((projectId: string) => {
    setSelectedProjectIds((previous) => toggledSet(previous, projectId));
  }, []);

  // Count what the map draws: a `vault-readme` is a document, not a node (same predicate as the
  // recent-changes lens).
  const drawnNodes = useMemo(() => nodes.filter((node) => isGraphDrawnKind(node.kind)), [nodes]);
  const ontologySize = drawnNodes.length;
  const projectSize = projects?.length ?? 0;
  // A project card is the same entity as its kind:project node, so projects already counted as
  // nodes are subtracted.
  const projectNodeCount = useMemo(() => drawnNodes.filter((node) => node.kind === "project").length, [drawnNodes]);
  const totalCorpus = ontologySize + Math.max(0, projectSize - projectNodeCount);
  const search = useOntologySearchPage({
    open,
    query,
    kinds: selectedKinds,
    projectIds: selectedProjectIds,
    projects: projects && onSelectProject ? projects : null,
    limit: RESULT_LIMIT,
    folderScope,
    revisionState,
    hasConcepts: totalCorpus > 0,
  });
  const failure = search.held?.status === "failed" ? search.held : null;
  // The last answer for an empty field draws on the first frame of the next opening.
  const [recent, setRecent] = useState<{ folderScope: string; answer: PaletteAnswer } | null>(null);
  const heldRecent = search.held?.status === "answered" && search.held.input === RECENT_INPUT ? search.held.value : null;
  if (heldRecent && recent?.answer !== heldRecent) setRecent({ folderScope, answer: heldRecent });
  const answer: PaletteAnswer | null =
    search.held?.status === "answered"
      ? search.held.value
      : search.held === null && recent?.folderScope === folderScope && query === "" && selectedKinds.size === 0 && selectedProjectIds.size === 0
        ? recent.answer
        : null;
  const answeredQuery = answer?.query ?? (search.held ? queryOfInput(search.held.input) : "");
  const ontologyPage = answer?.concepts ?? EMPTY_CONCEPT_PAGE;
  const projectPage = answer?.projects ?? EMPTY_PROJECT_PAGE;
  const projectResults = projectPage.results;
  const projectsFailure = answer?.projectsFailure ?? null;
  // A project node and its card are one entity; when the card is listed, the node row would repeat it.
  const ontologyResults = useMemo(() => {
    if (!onSelectProject || projectResults.length === 0) return ontologyPage.results;
    const listed = new Set(projectResults.map(({ project }) => `project:${project.slug}`));
    return ontologyPage.results.filter(({ node }) => node.kind !== "project" || !listed.has(node.id));
  }, [ontologyPage.results, projectResults, onSelectProject]);
  const hiddenProjectRows = ontologyPage.results.length - ontologyResults.length;
  const listedIds = useMemo(() => new Set(ontologyPage.results.map(({ node }) => node.id)), [ontologyPage.results]);
  const { rows: textResults, settling: textSettling } = useConceptsByText({
    rootPath: open ? textSearchRoot : null,
    query,
    nodes: drawnNodes,
    listed: listedIds,
    kinds: selectedKinds,
    projectIds: selectedProjectIds,
  });
  const listsProjects = Boolean(projects && projectResults.length > 0 && onSelectProject);
  const listsNames = ontologyResults.length > 0 || listsProjects;
  // While the next query settles, the last "nothing matches" stays, as the lists do: taken away and
  // put back on every letter, the sentence blinks.
  const listsNothing = answer !== null && answeredQuery.trim() !== "" && projectsFailure === null && !listsNames && textResults.length === 0;
  const [unmatchedQuery, setUnmatchedQuery] = useState<string | null>(null);
  const nextUnmatchedQuery = !listsNothing ? null : textSettling ? unmatchedQuery : answeredQuery;
  if (nextUnmatchedQuery !== unmatchedQuery) setUnmatchedQuery(nextUnmatchedQuery);
  const firstNameRow = ontologyResults[0]
    ? `ontology:${ontologyResults[0].node.id}`
    : listsProjects && projectResults[0]
      ? `project:${projectResults[0].project.slug}`
      : "";
  const firstRowValue = firstNameRow || (textResults[0] ? `ontology:${textResults[0].id}` : "");
  // A pick holds only on the list it was made on; each new answer starts on its own first row.
  const [pick, setPick] = useState<{ answer: PaletteAnswer | null; value: string } | null>(null);
  const selectedRowValue = pick && pick.answer === answer ? pick.value : firstRowValue;
  // A row picked by arrow or pointer since the last keystroke opens on Enter even while behind.
  const [pickedByPerson, setPickedByPerson] = useState(false);
  // Enter pressed while behind, for the input it was pressed on: the answer's first row opens.
  const [enterFor, setEnterFor] = useState<string | null>(null);
  const enterWaits = enterFor !== null && search.behind;
  const enterDue = enterFor !== null && !search.behind && search.held?.input === enterFor;
  const waitShown = search.waitNamed || enterWaits;

  const isEmptyQuery = answeredQuery.trim() === "";
  const locale = useLocale();
  const scopeName = useMemo(() => {
    if (projects?.length !== 1) return null;
    const project = projects[0];
    const projectNode = drawnNodes.find(
      (node) => node.kind === "project" && (node.id === `project:${project.slug}` || node.id.endsWith(`:${project.slug}`)),
    );
    const localized = projectNode?.displayLocales?.[locale]?.trim();
    return localized || project.name.trim() || null;
  }, [projects, drawnNodes, locale]);
  const scope = scopeName ?? t(placed("scopeFallback"));
  // The footer number is what was found, with the same card-and-node subtraction as `totalCorpus`.
  const projectNodeMatches = ontologyPage.totalByKind.project ?? 0;
  const totalMatches = ontologyPage.total + Math.max(0, projectPage.total - projectNodeMatches) + textResults.length;
  const hasFilter = selectedKinds.size > 0 || selectedProjectIds.size > 0;

  // Project chips come from the projects prop, or from distinct node projectIds when only nodes
  // flow; a horizontal virtualizer renders only visible chips, most relevant first.
  const projectChipSource = useMemo(() => buildProjectChips(projects, nodes), [projects, nodes]);

  // Chip widths vary with Korean labels: estimateSize is an average, measureElement corrects it,
  // overscan 4 avoids stutter.
  const projectScrollRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual owns imperative measurement functions; this component does not pass the virtualizer through memoized children.
  const projectVirtualizer = useVirtualizer({
    count: projectChipSource.length,
    horizontal: true,
    overscan: 4,
    getScrollElement: () => projectScrollRef.current,
    estimateSize: () => 110,
  });
  // The content mounts a render after `open` flips, so the virtualizer re-measures when its scroll
  // element arrives; the callback is stable and guarded because each measure is a render.
  const attachProjectScroll = useCallback(
    (element: HTMLDivElement | null) => {
      if (projectScrollRef.current === element) return;
      projectScrollRef.current = element;
      if (element) projectVirtualizer.measure();
    },
    [projectVirtualizer],
  );

  /**
   * Enter belongs to the focused control: stopped at the control's row in the bubble phase, so
   * cmdk's root only handles Enter from the search field.
   */
  const keepEnterOnTheFocusedControl = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter") return;
    if (event.target === inputRef.current) return;
    event.stopPropagation();
  };

  const closeAndClear = () => {
    onOpenChange(false);
    setQuery("");
    setSelectedKinds(new Set());
    setSelectedProjectIds(new Set());
    setEnterFor(null);
    setPickedByPerson(false);
  };

  // A changed folder drops a remembered Enter with the rows it was waiting on.
  const [enterScope, setEnterScope] = useState(folderScope);
  if (enterScope !== folderScope) {
    setEnterScope(folderScope);
    setEnterFor(null);
  }

  const changeQuery = (next: string) => {
    setQuery(next);
    setPickedByPerson(false);
  };

  /**
   * Enter in the field opens a picked row at once. Unpicked, it opens the first row of the answer
   * to what was typed: at once when caught up, else when that answer arrives. A failure asks again.
   */
  const handleCommandKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter") {
      setEnterFor(null);
      if (PICKING_KEYS.has(event.key)) setPickedByPerson(true);
      return;
    }
    if (event.target !== inputRef.current || isImeComposing(event) || pickedByPerson) return;
    if (failure && !search.behind) {
      event.preventDefault();
      search.askAgain();
      return;
    }
    if (search.behind) {
      event.preventDefault();
      setEnterFor(inputKeyOf(query, selectedKinds, selectedProjectIds));
    }
  };

  const openConcept = (node: KnowledgeGraphNode) => {
    selectedResultRef.current = true;
    onSelectNode(node);
    closeAndClear();
  };
  const openProject = (project: Project) => {
    selectedResultRef.current = true;
    onSelectProject?.(project);
    closeAndClear();
  };
  const firstConcept = ontologyResults[0]?.node ?? null;
  const firstProject = listsProjects ? (projectResults[0]?.project ?? null) : null;
  // The remembered Enter acts once, on the answer it waited for: a failure or an empty answer forgets it.
  const enterOpens = enterDue && !failure && (firstConcept !== null || firstProject !== null);
  if (enterDue && !enterOpens) setEnterFor(null);
  useEffect(() => {
    if (!enterOpens) return;
    if (firstConcept) openConcept(firstConcept);
    else if (firstProject) openProject(firstProject);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts on the answer's arrival only; the openers are rebuilt each render.
  }, [enterOpens, firstConcept, firstProject]);

  const conceptRow = ({ node, matched }: Pick<OntologySearchPage["results"][number], "node" | "matched">) => {
    // File-path element titles are demoted to mono tertiary, never hidden, because
    // the path is the row's only label.
    // Results use the name the map and INDEX draw.
    const label = node.display ?? node.title;
    const pathLike = node.kind === "element" && isPathLikeTitle(label);
    const reason = describeMatchReason({ matched, label, summary: node.summary, query: answeredQuery });
    return (
      <Command.Item
        key={`ontology:${node.id}`}
        value={`ontology:${node.id}`}
        onSelect={() => openConcept(node)}
        className="flex min-h-[var(--control-h-lg)] cursor-pointer items-center gap-2 rounded-chip px-3 py-2 text-body-lg text-[color:var(--color-text-secondary)] aria-selected:bg-[color:var(--color-indigo-a14)] aria-selected:text-[color:var(--color-text-primary)]"
      >
        {/* The map's own mark for the kind, so a list of one kind does not repeat its name on every row. */}
        <span data-search-result-kind={node.kind} className="inline-flex w-5 shrink-0 items-center justify-center text-[color:var(--color-text-tertiary)]">
          <OntologyMapKindGlyph kind={node.kind} />
          <span className="sr-only">{kindLabel(node.kind)}</span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-2">
          <span
            data-search-result-path-like={pathLike ? "true" : undefined}
            className={cn(
              "min-w-0 truncate md:flex-1",
              pathLike
                ? "font-mono text-body text-[color:var(--color-text-tertiary)]"
                : "text-[color:var(--color-text-primary)]",
            )}
          >
            <HighlightedText text={label} query={isEmptyQuery ? undefined : answeredQuery} />
          </span>
          {reason ? (
            <span
              data-search-result-reason={reason.kind}
              className={cn(
                reasonLineClass(reason),
                reason.kind === "id" && "font-mono text-caption",
              )}
            >
              <HighlightedText text={reason.text} query={reason.query} />
            </span>
          ) : null}
        </div>
      </Command.Item>
    );
  };

  const failureNote = (testId: string, sentence: string) => (
    <div data-testid={testId} className="flex flex-col items-center gap-3 px-3 py-6 text-center" onKeyDown={keepEnterOnTheFocusedControl}>
      <p className="text-body-lg text-[color:var(--color-text-secondary)]">{sentence}</p>
      <button
        type="button"
        data-testid="global-search-again"
        onClick={() => {
          search.askAgain();
          inputRef.current?.focus({ preventScroll: true });
        }}
        className={controlClass({ shape: "pill", size: "md", tone: "secondary" })}
      >
        {t("searchAgain")}
      </button>
    </div>
  );

  // cmdk's Command.Dialog has no Title or Description, so Radix Dialog is used directly with
  // visually hidden ones.
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          closeAndClear();
          return;
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          data-overlay-spring="true"
          className={cn(
            "fixed inset-0 z-50 bg-[color:var(--overlay-scrim)]",
            reducedMotion ? "overlay-fade-only" : "overlay-spring-scrim",
          )}
        />
        <Dialog.Content
          ref={contentRef}
          aria-label={t(placed("dialogAriaLabel"))}
          // Declares aria-modal: the app's global Escape handlers look for
          // `[role="dialog"][aria-modal="true"]`, or the first Escape is swallowed. The scrim and
          // focus trap make it true.
          aria-modal="true"
          data-overlay-spring="true"
          data-global-search-responsive-contract="mobile-sheet-md-floating"
          data-global-search-floating-width-token="--topology-search-sheet-floating-width"
          data-global-search-radius-token="--radius-sheet"
          data-global-search-mobile-bottom-reserve-token="--topology-mobile-bottom-tab-reserve"
          // Animation classes sit on Dialog.Content: Radix Presence listens only to animationend on
          // its own node, so a child's animation would unmount early.
          className={cn(
            "fixed inset-0 z-50 flex items-stretch justify-center md:items-start md:px-4 md:pt-[12vh]",
            reducedMotion ? "overlay-fade-only" : "overlay-spring-surface",
          )}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            previousFocusRef.current = document.activeElement as HTMLElement | null;
            selectedResultRef.current = false;
            keyboardInteractionRef.current = false;
            inputRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // Cancel returns to the opener; a map result continues on the map after Radix releases
            // focus.
            if (selectedResultRef.current && onSelectionFocus) {
              onSelectionFocus(keyboardInteractionRef.current);
              return;
            }
            // If something took focus during the exit (the shortcut sheet), it keeps it.
            const holder = document.activeElement;
            if (holder && holder !== document.body && holder !== document.documentElement) return;
            if (keyboardInteractionRef.current && [previousFocusRef.current?.dataset.surfaceRole, previousFocusRef.current?.dataset.role].includes(MAP_CANVAS_SURFACE_ROLE)) focusMapCanvasWhenReady(undefined, true);
            else previousFocusRef.current?.focus?.({ preventScroll: true });
          }}
          onKeyDownCapture={() => { keyboardInteractionRef.current = true; }}
          onEscapeKeyDown={() => { keyboardInteractionRef.current = true; }}
          onPointerDownCapture={() => {
            keyboardInteractionRef.current = false;
            setEnterFor(null);
          }}
          // Closes only when the full-screen wrapper itself is pressed: Radix's
          // `onPointerDownOutside` never fires because the scrim is inside Content. Matches the
          // settings sheet's scrim contract for mouse, touch and pen.
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closeAndClear();
          }}
        >
          <VisuallyHidden>
            <Dialog.Title>{t(placed("dialogTitle"))}</Dialog.Title>
            <Dialog.Description>
              {t(placed("dialogDescription"), { scope })}
            </Dialog.Description>
          </VisuallyHidden>
          <Command
            label={t(placed("commandLabel"))}
            shouldFilter={false}
            value={selectedRowValue}
            onValueChange={(value) => setPick({ answer, value })}
            onKeyDown={handleCommandKeyDown}
            className="flex h-[calc(100dvh-var(--topology-mobile-bottom-tab-reserve))] w-full flex-col overflow-hidden border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-2)] md:h-auto md:max-w-[var(--topology-search-sheet-floating-width)] md:rounded-sheet"
            onClick={(event) => event.stopPropagation()}
          >
        <div
          className="flex items-center gap-2 border-b border-[color:var(--color-divider)] px-4 py-3"
          onKeyDown={keepEnterOnTheFocusedControl}
        >
          <Search size={ICON_SIZE.md} className="shrink-0 text-[color:var(--color-text-quaternary)]" />
          <Command.Input
            ref={inputRef}
            value={query}
            onValueChange={changeQuery}
            placeholder={
              projects && projects.length > 0
                ? t('placeholderWithProjects')
                : t('placeholderOntologyOnly')
            }
            className="flex-1 bg-transparent text-body-lg text-[color:var(--color-text-primary)] placeholder:text-[color:var(--color-text-quaternary)] focus:outline-hidden"
          />
          <kbd className="hidden shrink-0 rounded-micro border border-[color:var(--color-overlay-3)] bg-[color:var(--color-overlay-2)] px-1.5 py-0.5 font-mono text-caption text-[color:var(--color-text-tertiary)] sm:inline-block">
            ESC
          </kbd>
          <CloseButton label={t(placed("closeAriaLabel"))} onClick={closeAndClear} data-testid="global-search-close" />
        </div>

        <div
          className="flex flex-col gap-1 border-b border-[color:var(--color-border-soft)] px-3 py-2"
          aria-label={t('filterAriaLabel')}
          data-testid="global-search-filter-row"
          onKeyDown={keepEnterOnTheFocusedControl}
        >
          <div className="flex items-center gap-2 overflow-x-auto">
            <span
              className="shrink-0 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-quaternary)]"
              aria-hidden
            >
              {t('kindLabel')}
            </span>
            {FILTER_KINDS.map((kind) => {
              const active = selectedKinds.has(kind);
              return (
                <button
                  key={`kind-${kind}`}
                  type="button"
                  onClick={() => toggleKind(kind)}
                  aria-pressed={active}
                  className={controlClass({
                    shape: "pill",
                    size: "sm",
                    active,
                    className: cn(
                      "shrink-0 uppercase tracking-[var(--tracking-caps-10)]",
                      !active &&
                        "hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-secondary)]",
                    ),
                  })}
                >
                  {kindLabel(kind)}
                </button>
              );
            })}
            {hasFilter ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedKinds(new Set());
                  setSelectedProjectIds(new Set());
                }}
                className={controlClass({ shape: "pill", size: "sm", tone: "secondary", className: "ml-auto shrink-0 uppercase tracking-[var(--tracking-caps-10)] hover:text-[color:var(--color-text-secondary)]" })}
              >
                {t('clearFilter')}
              </button>
            ) : null}
          </div>
          {projectChipSource.length > 0 ? (
            <div className="flex items-center gap-2">
              <span
                className="shrink-0 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-quaternary)]"
                aria-hidden
              >
                {t('projectLabel', { count: projectChipSource.length })}
              </span>
              {/*
               * The scroller height follows `--control-h-sm`; `overflow-x: auto` clips vertically,
               * so a fixed height cut the coarse-pointer chip.
               */}
              <div
                ref={attachProjectScroll}
                className="relative h-[var(--control-h-sm)] flex-1 overflow-x-auto"
              >
                <div
                  className="relative"
                  style={{
                    width: `${projectVirtualizer.getTotalSize()}px`,
                    height: "100%",
                  }}
                >
                  {projectVirtualizer.getVirtualItems().map((virtualItem) => {
                    const item = projectChipSource[virtualItem.index];
                    if (!item) return null;
                    const { slug, label } = item;
                    const active = selectedProjectIds.has(slug);
                    return (
                      <button
                        key={`project-${slug}`}
                        type="button"
                        onClick={() => toggleProjectId(slug)}
                        aria-pressed={active}
                        title={slug !== label ? slug : undefined}
                        ref={projectVirtualizer.measureElement}
                        data-index={virtualItem.index}
                        style={{
                          position: "absolute",
                          left: 0,
                          top: 0,
                          transform: `translateX(${virtualItem.start}px)`,
                        }}
                        className={controlClass({
                          shape: "pill",
                          size: "sm",
                          active,
                          className: cn(
                            "mr-1.5 whitespace-nowrap",
                            !active &&
                              "hover:border-[color:var(--color-border-strong)] hover:text-[color:var(--color-text-secondary)]",
                          ),
                        })}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <Command.List
          data-testid="global-search-list"
          data-answered-query={search.held || answer ? answeredQuery : undefined}
          aria-busy={search.behind}
          onPointerMove={() => setPickedByPerson(true)}
          className="flex-1 overflow-y-auto overscroll-y-contain px-2 py-2 md:max-h-[52vh] md:flex-none"
        >
          {failure ? (
            failureNote("global-search-failed", t("searchFailed", { code: failure.code }))
          ) : projectsFailure !== null ? null : (
            <Command.Empty className="px-3 py-6 text-center text-body-lg text-[color:var(--color-text-tertiary)]">
              {totalCorpus === 0 ? (
                t(placed("emptyNoCorpus"))
              ) : waitShown ? (
                <span data-testid="global-search-pending">{t("searching")}</span>
              ) : answer === null ? (
                // The line keeps its height and says nothing until the first answer arrives.
                "\u00a0"
              ) : isEmptyQuery ? (
                t("emptyIndexed", { count: totalCorpus })
              ) : nextUnmatchedQuery === null ? (
                // The line keeps its height and says nothing until the documents have been searched.
                "\u00a0"
              ) : hasFilter ? (
                t("emptyNoMatchFiltered", { query: nextUnmatchedQuery })
              ) : (
                t(placed("emptyNoMatch"), { query: nextUnmatchedQuery, scope })
              )}
            </Command.Empty>
          )}

          {ontologyResults.length > 0 ? (
            <Command.Group
              heading={
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {isEmptyQuery ? t('groupConceptRecent') : t('groupConceptMatch')} · {ontologyResults.length}
                  {ontologyPage.total - hiddenProjectRows > ontologyResults.length ? ` / ${ontologyPage.total - hiddenProjectRows}` : ""}
                </span>
              }
            >
              {ontologyResults.map(conceptRow)}
            </Command.Group>
          ) : null}

          {projects && projectResults.length > 0 && onSelectProject ? (
            <Command.Group
              heading={
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {isEmptyQuery ? t('groupProjectRecent') : t('groupProjectMatch')} · {projectResults.length}
                  {projectPage.total > projectResults.length ? ` / ${projectPage.total}` : ""}
                </span>
              }
            >
              {projectResults.map(({ project, matched }) => {
                const reason = describeMatchReason({ matched, label: project.name, summary: project.slug, query: answeredQuery });
                return (
                <Command.Item
                  key={`project:${project.slug}`}
                  value={`project:${project.slug}`}
                  onSelect={() => openProject(project)}
                  className="flex min-h-[var(--control-h-lg)] cursor-pointer items-center gap-2 rounded-chip px-3 py-2 text-body-lg text-[color:var(--color-text-secondary)] aria-selected:bg-[color:var(--color-indigo-a14)] aria-selected:text-[color:var(--color-text-primary)]"
                >
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[color:var(--color-indigo-a20)] bg-[color:var(--color-indigo-a06)] px-1.5 py-[1px] font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-indigo-text-strong)]">
                    {project.isHub ? t('hub') : t('project')}
                  </span>
                  {/* The reason: the slug until another field earned the row. */}
                  <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-2">
                    <span className="min-w-0 truncate text-[color:var(--color-text-primary)] md:flex-1">
                      <HighlightedText
                        text={projectDisplayName(project, locale)}
                        query={isEmptyQuery ? undefined : answeredQuery}
                      />
                    </span>
                    {reason ? (
                      <span
                        data-search-result-reason={reason.kind}
                        className={cn(
                          reasonLineClass(reason),
                          reason.kind !== "summary" && "font-mono",
                        )}
                      >
                        <HighlightedText text={reason.text} query={reason.query} />
                      </span>
                    ) : null}
                  </div>
                  {project.status?.trim() ? (
                    <span className="shrink-0 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-tertiary)]">
                      {project.status}
                    </span>
                  ) : null}
                </Command.Item>
                );
              })}
            </Command.Group>
          ) : null}

          {/* The concept rows stand: only the projects are missing, and the list says so. */}
          {projectsFailure !== null
            ? failureNote("global-search-projects-failed", t("projectsFailed", { code: projectsFailure }))
            : null}

          {textResults.length > 0 ? (
            <Command.Group
              data-testid="global-search-text-group"
              heading={
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {t('groupConceptText')} · {textResults.length}
                </span>
              }
            >
              {textResults.map((node) => conceptRow({ node }))}
            </Command.Group>
          ) : null}
        </Command.List>

        <div className="flex items-center justify-between gap-3 border-t border-[color:var(--color-divider)] bg-[color:var(--color-overlay-1)] px-4 py-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-text-quaternary)]">
          {/*
           * The count and the scope travel together in every state, since the dialog title is
           * visually hidden.
           */}
          {/* Only the scope name yields, by truncating. */}
          <span data-testid="global-search-footer-count" className="flex min-w-0 items-center gap-1">
            {failure || (waitShown && !listsNames) || (answer === null && !waitShown) ? null : (
              <>
                {waitShown ? (
                  <span data-testid="global-search-pending" className="shrink-0">{t("searching")}</span>
                ) : (
                  <span className="shrink-0">
                    {isEmptyQuery ? t("indexed", { count: totalCorpus }) : t("matches", { count: totalMatches })}
                  </span>
                )}
                <span aria-hidden className="shrink-0">·</span>
              </>
            )}
            <span data-testid="global-search-footer-scope" className="min-w-0 truncate">
              {scope}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-3">
            <span>{t('shortcutMove')}</span>
            <span>{t('shortcutSelect')}</span>
            <span>{t('shortcutClose')}</span>
          </span>
        </div>
          </Command>
          {/* The one live region: the failure, the named wait, then the answered count or sentence. */}
          <p role="status" data-testid="global-search-status" className="sr-only">
            {failure
              ? t("searchFailed", { code: failure.code })
              : waitShown
                ? t("searching")
                : search.behind || answer === null
                  ? ""
                  : projectsFailure !== null
                    ? `${t("matches", { count: totalMatches })}. ${t("projectsFailed", { code: projectsFailure })}`
                    : listsNames || textResults.length > 0
                    ? isEmptyQuery
                      ? t("indexed", { count: totalCorpus })
                      : t("matches", { count: totalMatches })
                    : nextUnmatchedQuery === null
                      ? ""
                      : hasFilter
                        ? t("emptyNoMatchFiltered", { query: nextUnmatchedQuery })
                        : t(placed("emptyNoMatch"), { query: nextUnmatchedQuery, scope })}
          </p>
          <div
            aria-hidden="true"
            data-testid="global-search-bottom-reserve-scrim"
            data-bottom-reserve-scrim-contract="opaque-sheet-continuation"
            data-bottom-reserve-token="--topology-mobile-bottom-tab-reserve"
            className="fixed inset-x-0 bottom-0 h-[var(--topology-mobile-bottom-tab-reserve)] border-t border-[color:var(--color-divider)] bg-[color:var(--color-panel)] md:hidden"
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
