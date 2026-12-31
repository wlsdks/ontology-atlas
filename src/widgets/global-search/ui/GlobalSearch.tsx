import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";
import { Command } from "cmdk";
import * as Dialog from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useReducedMotion } from "framer-motion";
import { Check, ListFilter, Search } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { useLocale, useTranslations } from "use-intl";
import { isGraphDrawnKind, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import { buildProjectChips } from "../lib/project-chips";
import { projectDisplayName, type Project } from "@/entities/project";
import { cn } from "@/shared/lib/cn";
import type { FilterChoice, FilterKeyName, GitUnknownName, NodeKind, ShownName, ValueCountRow } from "@/shared/lib/open-vault/open-vault-protocol";
import {
  CHANGED_DAYS,
  CREATED_BY_VALUE_KEYS,
  DIRECTION_VALUE_KEYS,
  FILTER_KEYS,
  REVIEW_VALUE_KEYS,
  choiceKey,
  searchFiltersOf,
  toggledChoice,
  valuesOf,
} from "../lib/search-filters";
import { SearchFilterRow } from "./SearchFilterRow";
import { Button, CloseButton, controlClass, HighlightedText } from "@/shared/ui";
import { unsearchedText } from "@/shared/lib/vault-folder/vault-index/text-search";
import { isPathLikeTitle, type OntologySearchPage } from "../lib/search-rows";
import { useConceptsByText } from "../model/use-concepts-by-text";
import { RECENT_INPUT, inputKeyOf, narrowingKeyOf, queryOfInput, useOntologySearchPage, type PaletteAnswer, type PaletteNarrowing } from "../model/use-ontology-search-page";
import { useCountWithout } from "../model/use-count-without";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import { isImeComposing } from "@/shared/lib/keyboard/ime-composition";
import { describeMatchReason, REASON_LINE_CLASS } from "../lib/match-reason";
import { screensNamed, type SearchScreen } from "../lib/screen-matches";
import { tasksNamed, type SearchTask } from "../lib/task-matches";
import { TaskRows } from "./TaskRows";
import { DESTINATION_ICON } from "@/shared/config/destinations";
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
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
  /** The concept selected on the map, which Relations reads; map only. */
  selectedConceptId?: string | null;
  /** Which Git read Changed and Code changed are counted from; map only. */
  gitLook?: number;
  /** Raised once Git has answered the map, so the counts waiting on it are asked again. */
  gitRead?: boolean;
  /** Opens Review, where what the filters list is confirmed. */
  onOpenReview?: () => void;
  /** The documents of a folder of plain notes, which hold nothing to search here; 0 for any other. */
  plainDocuments?: number;
  onOpenDocuments?: () => void;
  /** The screens the open folder has, found by name or by the work done there. */
  screens?: readonly SearchScreen[];
  onOpenScreen?: (address: AppAddress) => void;
  /** The tasks of Work, found by name, project or branch and opened by `onOpenScreen`. */
  tasks?: readonly SearchTask[];
  /** On Work a task is what a person looks for, so tasks stand over the concepts. */
  leadsWithTasks?: boolean;
  /** Asks the agent beside the map about a name nothing here matches; map only. */
  onAskAgent?: (query: string) => void;
}

const NO_SCREENS: readonly SearchScreen[] = [];
const NO_TASKS: readonly SearchTask[] = [];

/** A concept row's box, which a filter value and the offered row share so the list keeps one row shape. */
const ROW_CLASS =
  "flex min-h-[var(--control-h-lg)] cursor-pointer items-center gap-2 rounded-chip px-3 py-2 text-body-lg text-[color:var(--color-text-secondary)] aria-selected:bg-[color:var(--color-indigo-a14)] aria-selected:text-[color:var(--color-text-primary)]";

const GROUP_HEADING_CLASS =
  "px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]";

/** Stands for the shown count in the head's sentence, so the count can take its own ink in any word order. */
const SHOWN_MARK = "\u0000";

function shownOfTotal(sentence: string, shown: number) {
  const [before, after] = sentence.split(SHOWN_MARK);
  return (
    <>
      {before}
      <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{shown}</span>
      {after}
    </>
  );
}

/** Why a value has no count, in the person's words. */
const UNKNOWN_KEYS = {
  reading: "reading",
  "no-history": "changedNoHistory",
  "not-compared": "codeNotCompared",
} as const satisfies Record<GitUnknownName, string>;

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
  selectedConceptId = null,
  gitLook = 0,
  gitRead = false,
  onOpenReview,
  plainDocuments = 0,
  onOpenDocuments,
  screens = NO_SCREENS,
  onOpenScreen,
  tasks = NO_TASKS,
  leadsWithTasks = false,
  onAskAgent,
}: GlobalSearchProps) {
  const tf = useTranslations("searchWidgets.globalSearch.filters");
  const t = useTranslations("searchWidgets.globalSearch");
  const tReach = useTranslations("searchWidgets.reach");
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
  /** Asked once the dialog has let go of focus, or its focus return would take the caret from the message box. */
  const askOnCloseRef = useRef<string | null>(null);
  const keyboardInteractionRef = useRef(false);
  const openedByRef = useRef<"pointer" | "keyboard">("keyboard");
  const contentRef = useRef<HTMLDivElement | null>(null);
  /*
   * Release focus as soon as `open` turns false so the next key reaches the page during the exit
   * motion; `onCloseAutoFocus` still decides where it lands.
   */
  useLayoutEffect(() => {
    if (open) {
      askOnCloseRef.current = null;
      return;
    }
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

  /** The map's applied filter values, in the order they were applied. */
  const [applied, setApplied] = useState<readonly FilterChoice[]>([]);
  const [openKey, setOpenKey] = useState<FilterKeyName | null>(null);
  const [focusKey, setFocusKey] = useState<FilterKeyName | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pillRefs = useRef(new Map<FilterKeyName, HTMLButtonElement>());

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
  const locale = useLocale();
  const projectChipSource = useMemo(() => buildProjectChips(projects, nodes, locale), [locale, projects, nodes]);
  const filtering = onMap && totalCorpus > 0;
  const selectedConcept = useMemo(
    () => (selectedConceptId === null ? null : drawnNodes.find((node) => node.id === selectedConceptId) ?? null),
    [drawnNodes, selectedConceptId],
  );
  const filterKeys = useMemo(
    () => FILTER_KEYS.filter((key) => key !== "project" || projectChipSource.length >= 2),
    [projectChipSource.length],
  );
  const valueName = useCallback(
    (choice: FilterChoice): string => {
      switch (choice.key) {
        case "project":
          return projectChipSource.find((chip) => chip.slug === choice.value)?.label ?? choice.value;
        case "domain": {
          const node = drawnNodes.find((held) => held.id === choice.value);
          return node ? (node.displayLocales?.[locale]?.trim() || node.display || node.title) : choice.value;
        }
        case "kind":
          return kindLabel(choice.value);
        case "review":
          return tf(REVIEW_VALUE_KEYS[choice.value]);
        case "createdBy":
          return tf(CREATED_BY_VALUE_KEYS[choice.value]);
        case "changed":
          return tf("changedDays", { days: choice.value });
        case "relation":
          return tf(DIRECTION_VALUE_KEYS[choice.value]);
      }
    },
    [projectChipSource, drawnNodes, locale, kindLabel, tf],
  );
  const labelOf = useCallback(
    (key: FilterKeyName): string =>
      key === "project" ? t("project") : key === "kind" ? t("kindLabel") : tf(key === "relation" ? "relations" : key),
    [t, tf],
  );
  // The names typed words are compared with, in this language; Rust prepares them once per list.
  const offer = useMemo((): readonly ShownName[] => {
    const named = (value: FilterChoice): ShownName => ({ value, name: valueName(value) });
    return [
      ...FILTER_KINDS.map((kind) => named({ key: "kind", value: kind })),
      ...(Object.keys(REVIEW_VALUE_KEYS) as (keyof typeof REVIEW_VALUE_KEYS)[]).map((value) => named({ key: "review", value })),
      ...(Object.keys(CREATED_BY_VALUE_KEYS) as (keyof typeof CREATED_BY_VALUE_KEYS)[]).map((value) => named({ key: "createdBy", value })),
      ...CHANGED_DAYS.map((days) => named({ key: "changed", value: days })),
    ];
  }, [valueName]);
  const narrowing = useMemo(
    (): PaletteNarrowing | null =>
      filtering
        ? {
            filters: searchFiltersOf(applied, selectedConcept?.id ?? null, openKey === "relation"),
            count: openKey === "relation" && selectedConcept === null ? null : openKey,
            offer,
            git: { look: gitLook, nowMs },
            gitRead,
          }
        : null,
    [filtering, applied, selectedConcept, openKey, offer, gitLook, nowMs, gitRead],
  );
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
    narrowing,
  });
  const failure = search.held?.status === "failed" ? search.held : null;
  // The last answer for an empty field draws on the first frame of the next opening.
  const [recent, setRecent] = useState<{ folderScope: string; answer: PaletteAnswer } | null>(null);
  // On the map an empty field's input carries the filters' key too; with none active it is still the recent rows.
  const recentInput = filtering ? (applied.length === 0 && openKey === null ? inputKeyOf("", new Set(), new Set(), narrowingKeyOf(narrowing)) : null) : RECENT_INPUT;
  const heldRecent = search.held?.status === "answered" && search.held.input === recentInput ? search.held.value : null;
  if (heldRecent && recent?.answer !== heldRecent) setRecent({ folderScope, answer: heldRecent });
  const answer: PaletteAnswer | null =
    search.held?.status === "answered"
      ? search.held.value
      : search.held === null && recent?.folderScope === folderScope && query === "" && selectedKinds.size === 0 && selectedProjectIds.size === 0 && applied.length === 0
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
  const listedIds = useMemo(() => new Set(ontologyPage.results.map(({ node }) => node.id)), [ontologyPage.results]);
  const { rows: textResults, text: textSearch } = useConceptsByText({
    rootPath: open ? textSearchRoot : null,
    query,
    nodes: drawnNodes,
    listed: listedIds,
    kinds: selectedKinds,
    projectIds: selectedProjectIds,
  });
  // The filters narrow concepts; a project card passes none of them, so it leaves the list while one is on.
  const listsProjects = Boolean(projects && projectResults.length > 0 && onSelectProject) && !(filtering && applied.length > 0);
  const listsNames = ontologyResults.length > 0 || listsProjects;
  // While the next query settles, the last "nothing matches" stays, as the lists do: taken away and
  // put back on every letter, the sentence blinks.
  // With no concept to search nothing is asked, so no answer ever carries the query.
  const screenQuery = totalCorpus > 0 ? answeredQuery : query;
  const hasFilter = selectedKinds.size > 0 || selectedProjectIds.size > 0 || (filtering && applied.length > 0);
  const { rows: taskResults, total: taskTotal } = useMemo(() => tasksNamed(screenQuery, hasFilter ? NO_TASKS : tasks), [hasFilter, screenQuery, tasks]);
  const listsNothing = answer !== null && answeredQuery.trim() !== "" && projectsFailure === null && !listsNames && textResults.length === 0 && taskResults.length === 0;
  const [unmatchedQuery, setUnmatchedQuery] = useState<string | null>(null);
  const nextUnmatchedQuery = !listsNothing ? null : textSearch.kind === "asking" ? unmatchedQuery : answeredQuery;
  if (nextUnmatchedQuery !== unmatchedQuery) setUnmatchedQuery(nextUnmatchedQuery);
  const [heldUnsearched, setHeldUnsearched] = useState<ReturnType<typeof unsearchedText>>(null);
  const unsearched = textSearch.kind === "asking" ? heldUnsearched : unsearchedText(textSearch);
  if (unsearched !== heldUnsearched) setHeldUnsearched(unsearched);
  const filtersActive = filtering && applied.length > 0;
  const firstNameRow = ontologyResults[0]
    ? `ontology:${ontologyResults[0].node.id}`
    : listsProjects && projectResults[0]
      ? `project:${projectResults[0].project.slug}`
      : "";
  // A customer's folder holds no concept. Its text is searched in the Wiki, which its menu leaves out.
  const isCustomerFolder = screens.some((screen) => screen.id === "organization");
  const screenResults = useMemo(() => screensNamed(screenQuery, hasFilter ? NO_SCREENS : screens), [hasFilter, screenQuery, screens]);
  /** A document may still match, so Enter must not open the screen listed after the documents yet. */
  const documentsOut = totalCorpus > 0 && textSearch.kind === "asking";
  const firstTaskRow = taskResults[0] ? `task:${taskResults[0].task.id}` : "";
  const firstRowValue = (leadsWithTasks ? firstTaskRow : "")
    || firstNameRow
    || firstTaskRow
    || (textResults[0] ? `ontology:${textResults[0].id}` : "")
    || (screenResults[0] ? `screen:${screenResults[0].screen.id}` : "");
  const narrowed = filtering ? (answer?.narrowed ?? null) : null;
  // An opened pill's values replace the results; they show once Rust has counted that pill.
  const valueRows: readonly ValueCountRow[] | null =
    openKey !== null && narrowed?.countKey === openKey ? (narrowed.counts ?? []) : null;
  const relationNeedsSelection = openKey === "relation" && selectedConcept === null;
  const offered = openKey === null ? (narrowed?.offered ?? null) : null;
  const lastApplied = applied[applied.length - 1] ?? null;
  const without = useCountWithout({
    revisionState,
    query: answeredQuery,
    filters:
      filtersActive && answer !== null && ontologyPage.total === 0 && lastApplied !== null
        ? searchFiltersOf(applied.filter((choice) => choiceKey(choice) !== choiceKey(lastApplied)), selectedConcept?.id ?? null, false)
        : null,
    git: { look: gitLook, nowMs },
  });
  const connectTarget = useMemo(() => drawnNodes.find((node) => node.kind === "project") ?? null, [drawnNodes]);
  const firstEnabledValue = valueRows?.find((row) => row.count !== undefined && row.count > 0);
  // A pick holds only on the list it was made on; each new answer starts on its own first row.
  const [pick, setPick] = useState<{ answer: PaletteAnswer | null; value: string } | null>(null);
  const defaultRowValue = openKey !== null ? (firstEnabledValue ? `filter:${choiceKey(firstEnabledValue.value)}` : "") : firstRowValue;
  const selectedRowValue = pick && pick.answer === answer ? pick.value : defaultRowValue;
  // A row picked by arrow or pointer since the last keystroke opens on Enter even while behind.
  const [pickedByPerson, setPickedByPerson] = useState(false);
  // Enter pressed while behind, for the input it was pressed on: the answer's first row opens.
  const [enterFor, setEnterFor] = useState<string | null>(null);
  const enterWaits = enterFor !== null && search.behind;
  const enterDue = enterFor !== null && !search.behind && search.held?.input === enterFor;
  const waitShown = search.waitNamed || enterWaits;

  const isEmptyQuery = answeredQuery.trim() === "";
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
  const totalMatches = ontologyPage.total + Math.max(0, projectPage.total - projectNodeMatches) + textResults.length + taskTotal + screenResults.length;
  const unmatchedSentence =
    nextUnmatchedQuery === null
      ? null
      : [
          hasFilter ? t("emptyNoMatchFiltered", { query: nextUnmatchedQuery }) : t(placed("emptyNoMatch"), { query: nextUnmatchedQuery, scope }),
          unsearched && tReach(unsearched),
        ].filter(Boolean).join(" ");

  // A name nothing here matches may still be in the code, which the agent can read and this list cannot.
  const offersAgent = onAskAgent !== undefined && unmatchedSentence !== null && !hasFilter;
  const askAgent = (
    <Button variant="outline" size="sm" data-testid="global-search-ask-agent" onClick={() => {
      askOnCloseRef.current = answeredQuery.trim();
      closeAndClear();
    }}>
      {t("askAgent")}
    </Button>
  );

  // Project chips come from the projects prop, or from distinct node projectIds when only nodes
  // flow; a horizontal virtualizer renders only visible chips, most relevant first.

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
    setApplied([]);
    setOpenKey(null);
    setEnterFor(null);
    setPickedByPerson(false);
  };

  // A changed folder drops a remembered Enter with the rows it was waiting on.
  const [enterScope, setEnterScope] = useState(folderScope);
  if (enterScope !== folderScope) {
    setEnterScope(folderScope);
    setEnterFor(null);
    // Changing folders clears the filters.
    setApplied([]);
    setOpenKey(null);
  }

  // A value the folder no longer has (a deleted domain, the selected concept gone) goes back to idle.
  const missing = narrowed?.setAside.filter((row) => row.reason === "missing") ?? [];
  const missingKeys = new Set(missing.map((row) => choiceKey(row.value)));
  const appliedHeld = missingKeys.size > 0 ? applied.filter((choice) => !missingKeys.has(choiceKey(choice))) : applied;
  if (appliedHeld.length !== applied.length) setApplied(appliedHeld);

  const changeQuery = (next: string) => {
    setQuery(next);
    setPickedByPerson(false);
    setOpenKey(null);
  };

  const focusField = () => inputRef.current?.focus({ preventScroll: true });
  const pillKey = focusKey !== null && filterKeys.includes(focusKey) ? focusKey : (filterKeys[0] ?? "domain");
  const openPill = (key: FilterKeyName, by: "pointer" | "keyboard") => {
    openedByRef.current = by;
    setFocusKey(key);
    setPick(null);
    setOpenKey((current) => (current === key ? null : key));
    focusField();
  };
  const removePill = (key: FilterKeyName) => {
    setApplied((previous) => previous.filter((choice) => choice.key !== key));
  };
  const toggleValue = (choice: FilterChoice) => {
    setApplied((previous) => toggledChoice(previous, choice));
    setOpenKey(null);
    setPick(null);
    focusField();
  };
  const applyOffered = () => {
    if (!offered) return;
    setApplied((previous) => [...previous, ...offered.values.filter((value) => !valuesOf(previous, value.key).some((held) => choiceKey(held) === choiceKey(value)))]);
    setQuery(offered.rest);
    setPick(null);
    setPickedByPerson(false);
  };
  const clearFilters = () => {
    setApplied([]);
    setOpenKey(null);
    focusField();
  };

  /**
   * Enter in the field opens a picked row at once. Unpicked, it opens the first row of the answer
   * to what was typed: at once when caught up, else when that answer arrives. A failure asks again.
   */
  const handleCommandKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (filtering && event.target === inputRef.current && !isImeComposing(event)) {
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        // Handled here: the dialog's focus trap would otherwise wrap a Tab from the last stop.
        event.stopPropagation();
        setFocusKey(pillKey);
        pillRefs.current.get(pillKey)?.focus();
        return;
      }
      if (event.key === "Backspace" && query === "" && applied.length > 0) {
        event.preventDefault();
        const last = applied[applied.length - 1];
        if (last) removePill(last.key);
        return;
      }
      if (event.key === " " && openKey !== null) {
        event.preventDefault();
        const row = valueRows?.find((held) => `filter:${choiceKey(held.value)}` === selectedRowValue);
        if (row && row.count !== undefined && row.count > 0) toggleValue(row.value);
        return;
      }
    }
    if (event.key !== "Enter") {
      setEnterFor(null);
      if (PICKING_KEYS.has(event.key)) setPickedByPerson(true);
      return;
    }
    if (event.target !== inputRef.current || isImeComposing(event) || pickedByPerson || openKey !== null) return;
    if (failure && !search.behind) {
      event.preventDefault();
      search.askAgain();
      return;
    }
    if (search.behind || (documentsOut && !listsNames && taskResults.length === 0 && screenResults.length > 0)) {
      event.preventDefault();
      setEnterFor(inputKeyOf(query, selectedKinds, selectedProjectIds, narrowingKeyOf(narrowing)));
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
  const openScreen = (screen: SearchScreen) => {
    selectedResultRef.current = true;
    closeAndClear();
    onOpenScreen?.(screen.address);
  };
  const openTask = (task: SearchTask) => {
    selectedResultRef.current = true;
    closeAndClear();
    onOpenScreen?.(task.address);
  };
  const firstTask = taskResults[0]?.task ?? null;
  const firstConcept = ontologyResults[0]?.node ?? null;
  const firstProject = listsProjects ? (projectResults[0]?.project ?? null) : null;
  // The remembered Enter acts once, on the answer it waited for: a failure or an empty answer forgets it.
  const firstDocument = textResults[0] ?? null;
  const firstScreen = documentsOut ? null : (screenResults[0]?.screen ?? null);
  const enterOpens = enterDue && !failure && (firstTask !== null || firstConcept !== null || firstProject !== null || firstDocument !== null || firstScreen !== null);
  if (enterDue && !enterOpens && (failure || !documentsOut)) setEnterFor(null);
  useEffect(() => {
    if (!enterOpens) return;
    if (firstTask && leadsWithTasks) openTask(firstTask);
    else if (firstConcept) openConcept(firstConcept);
    else if (firstProject) openProject(firstProject);
    else if (firstTask) openTask(firstTask);
    else if (firstDocument) openConcept(firstDocument);
    else if (firstScreen) openScreen(firstScreen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts on the answer's arrival only; the openers are rebuilt each render.
  }, [enterOpens, firstTask, leadsWithTasks, firstConcept, firstProject, firstDocument, firstScreen]);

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
        className="flex min-h-[var(--control-h-lg)] cursor-pointer items-start gap-2 rounded-chip px-3 py-2 text-body-lg text-[color:var(--color-text-secondary)] aria-selected:bg-[color:var(--color-indigo-a14)] aria-selected:text-[color:var(--color-text-primary)]"
      >
        {/* The map's own mark for the kind, so a list of one kind does not repeat its name on every row. */}
        <span data-search-result-kind={node.kind} className="inline-flex h-[1lh] w-5 shrink-0 items-center justify-center text-[color:var(--color-text-tertiary)]">
          <OntologyMapKindGlyph kind={node.kind} />
          <span className="sr-only">{kindLabel(node.kind)}</span>
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            data-search-result-path-like={pathLike ? "true" : undefined}
            className={cn(
              "min-w-0 truncate",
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
                REASON_LINE_CLASS,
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

  const taskRows = (
    <TaskRows tasks={taskResults} query={screenQuery} rowClass={ROW_CLASS} onOpen={openTask} heading={<span className={GROUP_HEADING_CLASS}>{t("groupTasks")}</span>} />
  );

  const failureNote = (testId: string, code: string, sentence: string) => (
    <div data-testid={testId} data-code={code} className="flex flex-col items-center gap-3 px-3 py-6 text-center" onKeyDown={keepEnterOnTheFocusedControl}>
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

  // Answered here and not by Radix, which closes the dialog but leaves the press to whatever is behind.
  useEscapeLayer({
    open,
    onEscape: () => {
      keyboardInteractionRef.current = true;
      // The values close to the pill whose key opened them; a pill hands the key back to the field.
      if (openKey !== null) {
        const key = openKey;
        setOpenKey(null);
        if (openedByRef.current === "keyboard") pillRefs.current.get(key)?.focus();
        else focusField();
        return;
      }
      if (document.activeElement instanceof HTMLElement && document.activeElement.dataset.filterPillOpen !== undefined) {
        focusField();
        return;
      }
      closeAndClear();
    },
  });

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
          // Animation classes sit on Dialog.Content: Radix Presence listens only to animationend on
          // its own node, so a child's animation would unmount early.
          className={cn(
            "fixed inset-0 z-50 flex justify-center items-start px-4 pt-[12vh]",
            reducedMotion ? "overlay-fade-only" : "overlay-spring-surface",
          )}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            previousFocusRef.current = document.activeElement as HTMLElement | null;
            selectedResultRef.current = false;
            keyboardInteractionRef.current = false;
            setNowMs(Date.now());
            inputRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const asked = askOnCloseRef.current;
            askOnCloseRef.current = null;
            if (asked !== null) {
              onAskAgent?.(asked);
              return;
            }
            // Cancel returns to the opener; a map result continues on the map after Radix releases
            // focus.
            if (selectedResultRef.current && onSelectionFocus) {
              onSelectionFocus(keyboardInteractionRef.current);
              return;
            }
            // If something took focus during the exit (the shortcut sheet), it keeps it.
            const holder = document.activeElement;
            if (holder && holder !== document.body && holder !== document.documentElement) return;
            if (keyboardInteractionRef.current && [previousFocusRef.current?.dataset.surfaceRole, previousFocusRef.current?.dataset.role].includes(MAP_CANVAS_SURFACE_ROLE)) focusMapCanvasWhenReady(true);
            else previousFocusRef.current?.focus?.({ preventScroll: true });
          }}
          onKeyDownCapture={() => { keyboardInteractionRef.current = true; }}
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
            className="flex w-full flex-col overflow-hidden border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-2)] h-auto max-w-[var(--topology-search-sheet-floating-width)] rounded-sheet"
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
              hasFilter
                ? t('placeholderFiltered')
                : projects && projects.length > 0
                  ? t('placeholderWithProjects')
                  : t('placeholderOntologyOnly')
            }
            className="flex-1 bg-transparent text-body-lg text-[color:var(--color-text-primary)] placeholder:text-[color:var(--color-text-quaternary)] focus:outline-hidden"
          />
          <CloseButton label={t(placed("closeAriaLabel"))} onClick={closeAndClear} data-testid="global-search-close" />
        </div>

        {filtering ? (
          <SearchFilterRow
            keys={filterKeys}
            applied={applied}
            openKey={openKey}
            focusKey={pillKey}
            labelOf={labelOf}
            valueName={valueName}
            relationHint={selectedConcept === null ? tf("relationsNone") : null}
            relationConcept={selectedConcept ? (selectedConcept.displayLocales?.[locale]?.trim() || selectedConcept.display || selectedConcept.title) : null}
            onOpen={openPill}
            onRemove={removePill}
            onFocusKey={setFocusKey}
            onLeave={focusField}
            pillRefs={pillRefs}
          />
        ) : (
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
        )}

        <Command.List
          data-testid="global-search-list"
          data-answered-query={search.held || answer ? answeredQuery : undefined}
          aria-busy={search.behind}
          onPointerMove={() => setPickedByPerson(true)}
          className="overflow-y-auto overscroll-y-contain px-2 py-2 max-h-[52vh] flex-none"
        >
          {openKey !== null ? (
            relationNeedsSelection ? (
              <p data-testid="global-search-relations-select" className="px-3 py-6 text-center text-body-lg text-[color:var(--color-text-tertiary)]">
                {tf("relationsSelectFirst")}
              </p>
            ) : valueRows !== null ? (
              <Command.Group
                data-testid="global-search-filter-values"
                heading={<span className={GROUP_HEADING_CLASS}>{labelOf(openKey)}</span>}
              >
                {valueRows.flatMap((row) => {
                  const name = valueName(row.value);
                  const isApplied = applied.some((choice) => choiceKey(choice) === choiceKey(row.value));
                  const reason = row.unknown ? tf(UNKNOWN_KEYS[row.unknown]) : null;
                  const disabled = reason !== null || row.count === 0;
                  const item = (
                    <Command.Item
                      key={choiceKey(row.value)}
                      value={`filter:${choiceKey(row.value)}`}
                      disabled={disabled}
                      aria-label={`${name}, ${reason ?? row.count}`}
                      aria-checked={isApplied}
                      data-filter-value={choiceKey(row.value)}
                      onSelect={() => toggleValue(row.value)}
                      className={cn(ROW_CLASS, "data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-55")}
                    >
                      <span className="inline-flex w-5 shrink-0 items-center justify-center text-[color:var(--color-text-primary)]">
                        {isApplied ? <Check size={ICON_SIZE.md} aria-hidden /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-primary)]">{name}</span>
                      {reason !== null ? (
                        <span className="shrink-0 text-body text-[color:var(--color-text-quaternary)]">{reason}</span>
                      ) : (
                        <span data-filter-count className="min-w-[4ch] shrink-0 text-right text-body tabular-nums text-[color:var(--color-text-tertiary)]">{row.count}</span>
                      )}
                    </Command.Item>
                  );
                  // An action never sits inside an option: Connect code folder is the next row.
                  if (row.unknown !== "not-compared" || connectTarget === null) return [item];
                  return [
                    item,
                    <Command.Item
                      key="connect-code"
                      value="filter-action:connect-code"
                      data-filter-action="connect-code"
                      onSelect={() => openConcept(connectTarget)}
                      className={ROW_CLASS}
                    >
                      <span className="w-5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-[color:var(--color-text-secondary)] underline underline-offset-2">{tf("connectCode")}</span>
                    </Command.Item>,
                  ];
                })}
              </Command.Group>
            ) : null
          ) : (
          <>
          {offered ? (
            <div className="mx-1 mb-1 border-b border-[color:var(--color-border-soft)] pb-1">
              <Command.Item
                value="filter-offered"
                data-testid="global-search-offered"
                aria-label={`${tf("offered", { filter: offered.values.map((value) => labelOf(value.key)).join(", "), value: offered.values.map(valueName).join(", ") })}, ${offered.count}`}
                onSelect={applyOffered}
                className={ROW_CLASS}
              >
                <span className="inline-flex w-5 shrink-0 items-center justify-center text-[color:var(--color-text-tertiary)]">
                  <ListFilter size={ICON_SIZE.md} aria-hidden />
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-3 truncate">
                  {offered.values.map((value) => (
                    <span key={choiceKey(value)} className="truncate">
                      <span className="text-[color:var(--color-text-tertiary)]">{`${labelOf(value.key)}: `}</span>
                      <span className="text-[color:var(--color-text-primary)]">
                        <HighlightedText text={valueName(value)} query={answeredQuery} />
                      </span>
                    </span>
                  ))}
                </span>
                <span data-filter-count className="min-w-[4ch] shrink-0 text-right text-body tabular-nums text-[color:var(--color-text-tertiary)]">{offered.count}</span>
              </Command.Item>
            </div>
          ) : null}
          {filtersActive && narrowed ? (
            <div data-testid="global-search-filter-head" className="flex min-h-8 items-center gap-4 px-2 py-1 text-body">
              <button type="button" onClick={clearFilters} className={controlClass({ shape: "link", size: "lg", className: "text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]" })}>
                {t("clearFilter")}
              </button>
              <span className="ml-auto flex items-center gap-4">
                {applied.some((choice) => choice.key === "review") && ontologyPage.total > 0 && onOpenReview ? (
                  <button type="button" data-testid="global-search-open-review" onClick={() => { selectedResultRef.current = true; onOpenReview(); closeAndClear(); }} className={controlClass({ shape: "link", size: "lg", className: "text-[color:var(--color-text-secondary)] underline underline-offset-2" })}>
                    {tf("openInReview")}
                  </button>
                ) : null}
                <span data-testid="global-search-shown-of-total" className="tabular-nums text-[color:var(--color-text-secondary)]">
                  {shownOfTotal(tf("shownOfTotal", { shown: SHOWN_MARK, total: ontologySize }), ontologyPage.total)}
                </span>
              </span>
            </div>
          ) : null}
          {filtersActive && narrowed && answer !== null && !search.behind && ontologyPage.total === 0 && textResults.length === 0 && lastApplied ? (
            <div data-testid="global-search-filters-empty" className="flex flex-col items-center gap-3 px-3 py-6">
              <p className="text-center text-body-lg text-[color:var(--color-text-tertiary)]">
                {without === null ? "\u00a0" : tf("emptyFiltered", { value: valueName(lastApplied), count: without.count })}
              </p>
              <Button variant="outline" size="sm" onClick={() => { setApplied((previous) => previous.filter((choice) => choiceKey(choice) !== choiceKey(lastApplied))); focusField(); }}>
                {tf("removeValue", { value: valueName(lastApplied) })}
              </Button>
            </div>
          ) : null}
          {failure ? (
            failureNote("global-search-failed", failure.code, t("searchFailed"))
          ) : projectsFailure !== null || (filtersActive && ontologyPage.total === 0 && answer !== null) ? null : (
            <Command.Empty className="px-3 py-6 text-center text-body-lg text-[color:var(--color-text-tertiary)]">
              {totalCorpus === 0 && isCustomerFolder ? (
                <span className="flex flex-col items-center gap-3">
                  {t("emptyCustomerFolder")}
                  <Button variant="outline" size="sm" data-testid="global-search-open-wiki" onClick={() => { closeAndClear(); onOpenScreen?.(DESTINATION_ADDRESS.library); }}>
                    {t("openWiki")}
                  </Button>
                </span>
              ) : totalCorpus === 0 && plainDocuments > 0 ? (
                <span className="flex flex-col items-center gap-3">
                  {t("emptyDocumentsOnly", { count: plainDocuments })}
                  <Button variant="outline" size="sm" data-testid="global-search-open-documents" onClick={() => { closeAndClear(); onOpenDocuments?.(); }}>
                    {t("openDocuments")}
                  </Button>
                </span>
              ) : totalCorpus === 0 ? (
                t(placed("emptyNoCorpus"))
              ) : waitShown ? (
                <span data-testid="global-search-pending">{t("searching")}</span>
              ) : answer === null ? (
                // The line keeps its height and says nothing until the first answer arrives.
                "\u00a0"
              ) : isEmptyQuery ? (
                t("emptyIndexed", { count: totalCorpus })
              ) : (
                // The line keeps its height and says nothing until the documents have been searched.
                <span className="flex flex-col items-center gap-3">
                  {unmatchedSentence ?? "\u00a0"}
                  {offersAgent ? askAgent : null}
                </span>
              )}
            </Command.Empty>
          )}

          {leadsWithTasks ? taskRows : null}
          {ontologyResults.length > 0 ? (
            <Command.Group
              heading={filtersActive ? undefined :
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {isEmptyQuery ? t('groupConcepts') : t('groupConceptMatch')}
                </span>
              }
            >
              {ontologyResults.map(conceptRow)}
            </Command.Group>
          ) : null}

          {listsProjects ? (
            <Command.Group
              heading={
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {isEmptyQuery ? t('groupProjectRecent') : t('groupProjectMatch')}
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
                  className="flex min-h-[var(--control-h-lg)] cursor-pointer items-start gap-2 rounded-chip px-3 py-2 text-body-lg text-[color:var(--color-text-secondary)] aria-selected:bg-[color:var(--color-indigo-a14)] aria-selected:text-[color:var(--color-text-primary)]"
                >
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[color:var(--color-indigo-a20)] bg-[color:var(--color-indigo-a06)] px-1.5 py-[1px] font-mono text-caption uppercase tracking-[var(--tracking-caps-10)] text-[color:var(--color-indigo-text-strong)]">
                    {project.isHub ? t('hub') : t('project')}
                  </span>
                  {/* The reason: the slug until another field earned the row. */}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">
                      <HighlightedText
                        text={projectDisplayName(project, locale)}
                        query={isEmptyQuery ? undefined : answeredQuery}
                      />
                    </span>
                    {reason ? (
                      <span
                        data-search-result-reason={reason.kind}
                        className={cn(
                          REASON_LINE_CLASS,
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
            ? failureNote("global-search-projects-failed", projectsFailure, t("projectsFailed"))
            : null}

          {leadsWithTasks ? null : taskRows}
          {textResults.length > 0 ? (
            <Command.Group
              data-testid="global-search-text-group"
              heading={
                <span className="px-2 pb-1 pt-2 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {t('groupConceptText')}
                </span>
              }
            >
              {textResults.map((node) => conceptRow({ node }))}
            </Command.Group>
          ) : null}
          {screenResults.length > 0 ? (
            <Command.Group data-testid="global-search-screens" heading={<span className={GROUP_HEADING_CLASS}>{t("screens.heading")}</span>}>
              {screenResults.map(({ screen, foundBy }) => (
                <Command.Item key={screen.id} value={`screen:${screen.id}`} onSelect={() => openScreen(screen)} className={ROW_CLASS}>
                  <span className="inline-flex w-5 shrink-0 items-center justify-center text-[color:var(--color-text-tertiary)]">
                    <AtlasIcon name={DESTINATION_ICON[screen.destination]} className="size-4" />
                  </span>
                  <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">
                    <HighlightedText text={screen.name} query={screenQuery} />
                  </span>
                  {screen.within ? <span className="min-w-0 truncate text-label text-[color:var(--color-text-tertiary)]">{screen.within}</span> : null}
                  {foundBy ? (
                    <span data-search-result-reason="word" className="min-w-0 truncate text-label text-[color:var(--color-text-tertiary)]">
                      <HighlightedText text={foundBy} query={screenQuery} />
                    </span>
                  ) : null}
                </Command.Item>
              ))}
            </Command.Group>
          ) : null}
          </>
          )}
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
            {filtering ? <span>{tf('shortcutFilters')}</span> : null}
            <span>{t('shortcutMove')}</span>
            <span>{t('shortcutSelect')}</span>
            <span>{t('shortcutClose')}</span>
          </span>
        </div>
          </Command>
          {/* The one live region: the failure, the named wait, then the answered count or sentence. */}
          <p role="status" data-testid="global-search-status" className="sr-only">
            {failure
              ? t("searchFailed")
              : waitShown
                ? t("searching")
                : search.behind || answer === null
                  ? ""
                  : projectsFailure !== null
                    ? `${t("matches", { count: totalMatches })}. ${t("projectsFailed")}`
                    : filtersActive && narrowed
                    ? tf("shownOfTotal", { shown: ontologyPage.total, total: ontologySize })
                    : listsNames || textResults.length > 0 || taskResults.length > 0 || screenResults.length > 0
                    ? isEmptyQuery
                      ? t("indexed", { count: totalCorpus })
                      : t("matches", { count: totalMatches })
                    : (unmatchedSentence ?? "")}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
