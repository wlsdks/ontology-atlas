import { DEFAULT_EXPAND } from "@/shared/lib/preferences/expand-preferences";
import type { ProjectCategory } from "@/entities/project";
import type { ProjectImpactMode } from "@/entities/project";
import { BUSINESS_FLOW_ASK_VALUE } from "@/entities/knowledge-graph";
import {
  HOME_QUERY_KEYS,
  RETIRED_HOME_MAP_VIEWS,
  type HOME_LENSES,
  type HOME_MAP_VIEWS,
  type HomeSearch,
} from "@/shared/lib/navigation/screen-searches";
import type { FirstWordsNodeIntentKind } from "@/features/vault-agent";
import type { IndexPanelState } from "@/widgets/topology-index-panel";
import type { PlaceId } from "@/shared/lib/workarounds";

export type { HomeSearch } from "@/shared/lib/navigation/screen-searches";

type HomePulseMode = NonNullable<HomeSearch["pulse"]>;
export type TopologyAnalysisMode = NonNullable<HomeSearch["mode"]>;

export interface HomeRouteState {
  selectedSlug: string | null;
  activeCategory: ProjectCategory | null;
  focusedHubSlug: string | null;
  impactMode: ProjectImpactMode;
  pulseMode: HomePulseMode;
  analysisMode: TopologyAnalysisMode;
  pathSourceSlug: string | null;
  pathTargetSlug: string | null;
  createNodeIntent: boolean;
  meaningEditorIntent: boolean;
  meaningEditParam: string | null;
  indexState: IndexPanelState | null;
  /**
   * `?ask=`: only the intent kind, since the map composes the sentence and prose does not belong in
   * an address. Never copied into React state; closing the agent panel clears it. Unknown values
   * parse to null.
   */
  askIntent: FirstWordsNodeIntentKind | null;
  // The whole-graph `ask` value, parsed apart from `askIntent` because that type means an intent
  // about one node.
  // Only the name travels; the sentence is rebuilt at the destination, so a shared link carries no
  // folder text.
  askBusinessFlow: boolean;
  expandedParents: string[];
  realmSlug: string | null;
  /**
   * `?recent=auto|1|7|30` lights nodes changed in the last N days ("auto" is the adaptive window
   * of `useAdaptiveRecentChanges`). One URL value drives both the INDEX lens and the map, so their
   * windows cannot disagree; null is off.
   */
  recentWindow: RecentSpotlightWindow | null;
  constellationIntent: string | null;
  mapView: HomeMapView | null;
  /** `?lens=`: a lens over the flat map, which the map switches to when one opens. */
  lens: HomeLens | null;
  /** `?lensPlace=`: the place chosen in the lens. Its details stand where a concept's card does, so an open card has none beside it. */
  lensPlaceId: PlaceId | null;
}

export type HomeMapView = (typeof HOME_MAP_VIEWS)[number];
export type HomeLens = (typeof HOME_LENSES)[number];

function isRetiredMapView(view: string): view is keyof typeof RETIRED_HOME_MAP_VIEWS {
  return Object.hasOwn(RETIRED_HOME_MAP_VIEWS, view);
}

function mapViewOf(view: HomeSearch["view"]): HomeMapView | null {
  if (view === undefined) return null;
  return isRetiredMapView(view) ? RETIRED_HOME_MAP_VIEWS[view] : view;
}

type RecentSpotlightWindow = "auto" | 1 | 7 | 30;

/**
 * Clears vault-scoped state the moment vault identity changes, so a stale name never crosses the
 * boundary. Path mode falls back to overview, since a path without endpoints claims nothing. Never
 * called on first mount: a `?p=` there was handed over (deep link, handoff, bookmark), and a broken
 * external link is reported honestly, not erased.
 */
export function clearVaultScopedRouteState(current: HomeRouteState): HomeRouteState {
  return {
    ...current,
    selectedSlug: null,
    activeCategory: null,
    focusedHubSlug: null,
    pathSourceSlug: null,
    pathTargetSlug: null,
    expandedParents: [],
    realmSlug: null,
    constellationIntent: null,
    lensPlaceId: null,
    meaningEditorIntent: false,
    meaningEditParam: null,
    analysisMode: current.analysisMode === "path" ? "overview" : current.analysisMode,
  };
}

export function isDeeplinkRouteState(state: HomeRouteState): boolean {
  return Boolean(
    state.selectedSlug ||
      state.activeCategory ||
      state.focusedHubSlug ||
      state.pathSourceSlug ||
      state.pathTargetSlug ||
      state.expandedParents.length > 0 ||
      state.realmSlug ||
      state.constellationIntent ||
      state.lensPlaceId ||
      state.meaningEditParam,
  );
}

export const DEFAULT_HOME_ROUTE_STATE: HomeRouteState = {
  selectedSlug: null,
  activeCategory: null,
  focusedHubSlug: null,
  impactMode: "none",
  pulseMode: "all",
  analysisMode: "overview",
  pathSourceSlug: null,
  pathTargetSlug: null,
  createNodeIntent: false,
  meaningEditorIntent: false,
  meaningEditParam: null,
  indexState: null,
  askIntent: null,
  askBusinessFlow: false,
  expandedParents: [],
  realmSlug: null,
  recentWindow: null,
  constellationIntent: null,
  mapView: null,
  lens: null,
  lensPlaceId: null,
};

function parseRecentWindowParam(raw: HomeSearch["recent"]): RecentSpotlightWindow | null {
  if (raw === undefined) return null;
  return raw === "auto" ? "auto" : (Number(raw) as RecentSpotlightWindow);
}

function serializeRecentWindowParam(window: RecentSpotlightWindow | null): HomeSearch["recent"] {
  if (window === null) return undefined;
  return window === "auto" ? "auto" : (String(window) as HomeSearch["recent"]);
}

export function parseExpandedParentsParam(
  raw: string | null | undefined,
  max: number = MAX_EXPANDED_PARENTS,
): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const slug = part.trim();
    if (slug === "" || seen.has(slug)) continue;
    seen.add(slug);
    result.push(slug);
  }
  // A deep link gets the same cap, or one link bypasses it; the tail is kept, like the toggle's
  // LRU eviction.
  const cap = Math.max(1, Math.floor(max));
  return result.length > cap ? result.slice(result.length - cap) : result;
}

/**
 * Caps expanded parents because the multiplier is there: five open parents left ~150 unlabelled
 * nodes. 3 fits a comparison (this, that, where I came from). The user can change it in Settings
 * (1-6); `DEFAULT_EXPAND.maxOpenParents` is the one source.
 */
export const MAX_EXPANDED_PARENTS = DEFAULT_EXPAND.maxOpenParents;

/**
 * Keeps the tail, like `toggleExpandedParent`'s LRU. Separate from parsing
 * because `parseHomeRouteState` knows only the default cap, so the screen applies the user's cap
 * once more.
 */
export function limitExpandedParents(slugs: readonly string[], max: number): string[] {
  const cap = Math.max(1, Math.floor(max));
  return slugs.length > cap ? slugs.slice(slugs.length - cap) : [...slugs];
}

/**
 * Collapsing always works; expanding past the cap closes the longest-open parent (LRU), because an
 * ignored click reads as broken with nowhere to explain why.
 */
export function toggleExpandedParent(
  current: readonly string[],
  parentId: string,
  max: number = MAX_EXPANDED_PARENTS,
): string[] {
  if (current.includes(parentId)) {
    return current.filter((id) => id !== parentId);
  }
  const next = [...current, parentId];
  const cap = Math.max(1, Math.floor(max));
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/**
 * Appends every `contains` ancestor of `targetId` nearest-first, skipping expanded ones; a visited
 * set blocks cycles. O(depth). HomePage applies it once on load and round-trips the URL.
 */
export function deriveDeeplinkAncestorExpansion(
  targetId: string | null,
  parentOf: ReadonlyMap<string, string>,
  currentExpanded: readonly string[],
): string[] {
  if (!targetId) return [...currentExpanded];
  const seen = new Set<string>(currentExpanded);
  const guard = new Set<string>([targetId]);
  const additions: string[] = [];
  let cursor = parentOf.get(targetId);
  while (cursor !== undefined && !guard.has(cursor)) {
    guard.add(cursor);
    if (!seen.has(cursor)) {
      seen.add(cursor);
      additions.push(cursor);
    }
    cursor = parentOf.get(cursor);
  }
  return additions.length === 0
    ? [...currentExpanded]
    : [...currentExpanded, ...additions];
}

export function enterRealmRouteState(
  current: HomeRouteState,
  slug: string,
): HomeRouteState {
  return {
    ...current,
    realmSlug: slug,
    analysisMode: current.analysisMode === "path" ? "overview" : current.analysisMode,
    pathSourceSlug: null,
    pathTargetSlug: null,
    selectedSlug: null,
    focusedHubSlug: null,
    expandedParents: [],
  };
}

/** What was chosen before inside-only opened: a person who had nothing chosen goes back to nothing chosen. */
export interface OutsideRealm {
  selectedSlug: string | null;
  expandedParents: string[];
}

/** Leaves inside-only for where the person was; with no memory of it (a link straight inside) its own concept is chosen. */
export function exitRealmRouteState(current: HomeRouteState, outside: OutsideRealm | null = null): HomeRouteState {
  return {
    ...current,
    realmSlug: null,
    ...(outside ?? { selectedSlug: current.realmSlug }),
    focusedHubSlug: null,
    analysisMode: current.analysisMode === "path" ? "overview" : current.analysisMode,
    pathSourceSlug: null,
    pathTargetSlug: null,
  };
}

/**
 * Node ids are `kind:slug`, so a hand-typed bare slug matched nothing and showed a raw chip.
 * Returns the exact id, else the canonical id for a bare slug, else null (the caller hides the
 * chip).
 */
export function resolveRealmNodeId(
  realmSlug: string | null,
  nodeIds: Iterable<string>,
): string | null {
  if (!realmSlug) return null;
  const hasKindPrefix = realmSlug.includes(":");
  let bareMatch: string | null = null;
  for (const id of nodeIds) {
    if (id === realmSlug) return id;
    if (!hasKindPrefix && bareMatch === null) {
      const colon = id.indexOf(":");
      if (colon >= 0 && id.slice(colon + 1) === realmSlug) bareMatch = id;
    }
  }
  return bareMatch;
}

export function parseHomeRouteState(search: HomeSearch): HomeRouteState {
  const rawSelectedSlug = search[HOME_QUERY_KEYS.project] ?? null;
  // A deep link honours its stated mode: selectedSlug never promotes to focus at parse time.
  const analysisMode = search[HOME_QUERY_KEYS.mode] ?? DEFAULT_HOME_ROUTE_STATE.analysisMode;
  const pathSourceSlug =
    search[HOME_QUERY_KEYS.pathSource] ??
    search[HOME_QUERY_KEYS.pathSourceAlias] ??
    (analysisMode === "path" ? rawSelectedSlug : null);
  const pathTargetSlug =
    search[HOME_QUERY_KEYS.pathTarget] ??
    search[HOME_QUERY_KEYS.pathTargetAlias] ??
    null;
  const pathResultComplete = Boolean(
    analysisMode === "path" && pathSourceSlug && pathTargetSlug,
  );
  const workbench = search[HOME_QUERY_KEYS.workbench];
  const meaningEditorIntent = workbench === "edit";
  const ask = search[HOME_QUERY_KEYS.ask];
  const selectedSlug = pathResultComplete ? null : rawSelectedSlug;
  const lens = search[HOME_QUERY_KEYS.lens] ?? null;

  return {
    selectedSlug,
    activeCategory: search[HOME_QUERY_KEYS.category] ?? null,
    focusedHubSlug: pathResultComplete
      ? null
      : search[HOME_QUERY_KEYS.hub] ?? null,
    impactMode: pathResultComplete
      ? DEFAULT_HOME_ROUTE_STATE.impactMode
      : search[HOME_QUERY_KEYS.impact] ?? DEFAULT_HOME_ROUTE_STATE.impactMode,
    pulseMode: search[HOME_QUERY_KEYS.pulse] ?? DEFAULT_HOME_ROUTE_STATE.pulseMode,
    analysisMode,
    pathSourceSlug,
    pathTargetSlug,
    createNodeIntent:
      search[HOME_QUERY_KEYS.create] === "concept" || workbench === "create",
    meaningEditorIntent,
    meaningEditParam: meaningEditorIntent
      ? search[HOME_QUERY_KEYS.edit] ?? null
      : null,
    indexState: search[HOME_QUERY_KEYS.index] ?? null,
    askIntent: ask === undefined || ask === BUSINESS_FLOW_ASK_VALUE ? null : ask,
    askBusinessFlow: ask === BUSINESS_FLOW_ASK_VALUE,
    expandedParents: parseExpandedParentsParam(search[HOME_QUERY_KEYS.open]),
    realmSlug: search[HOME_QUERY_KEYS.realm] || null,
    recentWindow: parseRecentWindowParam(search[HOME_QUERY_KEYS.recent]),
    constellationIntent: search[HOME_QUERY_KEYS.constellation] || null,
    mapView: mapViewOf(search[HOME_QUERY_KEYS.view]),
    lens,
    lensPlaceId: standingLensPlace({ lens, selectedSlug, lensPlaceId: search[HOME_QUERY_KEYS.lensPlace] ?? null }),
  };
}

/** The chosen place while its details can stand: with the lens closed or a concept's card open, none is chosen. */
function standingLensPlace({ lens, selectedSlug, lensPlaceId }: Pick<HomeRouteState, "lens" | "selectedSlug" | "lensPlaceId">): PlaceId | null {
  return lens === null || selectedSlug ? null : lensPlaceId;
}

/** The map with the open concept let go: a background click, Escape or the card's own close. */
export function closeConceptRouteState(current: HomeRouteState): HomeRouteState {
  return {
    ...current,
    selectedSlug: null,
    focusedHubSlug: null,
    impactMode: "none",
    meaningEditorIntent: false,
    meaningEditParam: null,
    // Click selects, badge expands, close collapses.
    analysisMode: current.analysisMode === "focus" ? "overview" : current.analysisMode,
  };
}

/** The lens with `placeId` chosen, in the seat an open concept's card gives up for it; null chooses none. */
export function selectLensPlaceRouteState(current: HomeRouteState, placeId: PlaceId | null): HomeRouteState {
  const seated = placeId !== null && current.selectedSlug !== null ? closeConceptRouteState(current) : current;
  return { ...seated, lensPlaceId: placeId };
}

export function selectTopologyNodeRouteState(
  current: HomeRouteState,
  slug: string,
  options?: { isHub?: boolean; preserveImpact?: boolean },
): HomeRouteState {
  return {
    ...current,
    selectedSlug: slug,
    focusedHubSlug: options?.isHub ? slug : null,
    impactMode: options?.preserveImpact ? current.impactMode : "none",
    meaningEditorIntent: false,
    meaningEditParam: null,
    // A click only selects and never changes mode: auto-promotion stacked select, expand, relayout
    // and fit on one click. Focus comes only from a card badge, double click or deep link.
    analysisMode: current.analysisMode,
  };
}

export function selectTopologyPathRouteState(
  current: HomeRouteState,
  selection: { sourceSlug: string | null; targetSlug: string | null },
): HomeRouteState {
  const hasCompletePath = Boolean(selection.sourceSlug && selection.targetSlug);
  return {
    ...current,
    analysisMode: "path",
    selectedSlug: hasCompletePath
      ? null
      : selection.sourceSlug ?? current.selectedSlug,
    focusedHubSlug: hasCompletePath ? null : current.focusedHubSlug,
    impactMode: hasCompletePath ? "none" : current.impactMode,
    pathSourceSlug: selection.sourceSlug,
    pathTargetSlug: selection.targetSlug,
    // A path opened over the lens lets its place go; one chosen while the path is shown stays.
    lensPlaceId: current.analysisMode === "path" ? current.lensPlaceId : null,
    meaningEditorIntent: false,
    meaningEditParam: null,
  };
}

/** The path view left, with the concept chosen before it still chosen. */
export function leavePathRouteState(current: HomeRouteState): HomeRouteState {
  return { ...current, analysisMode: "overview", pathSourceSlug: null, pathTargetSlug: null };
}

/**
 * The same map with nothing that would hide `conceptId`: a path view draws its own concepts alone, and
 * an area only what it holds.
 */
export function showConceptRouteState(
  current: HomeRouteState,
  conceptId: string,
  realmSlug: string | null,
  parentOf: ReadonlyMap<string, string>,
): HomeRouteState {
  const shown = current.analysisMode === "path" ? leavePathRouteState(current) : current;
  const inRealm = realmSlug === null || realmSlug === conceptId || deriveDeeplinkAncestorExpansion(conceptId, parentOf, []).includes(realmSlug);
  return inRealm ? shown : { ...shown, realmSlug: null };
}

/**
 * The one entry for a canvas node click. In path mode without a source the node becomes the source;
 * with a source a different node becomes (or replaces) the target; anything else is ordinary
 * selection. Routing path clicks through ordinary selection left `pathTargetSlug` empty and the
 * copy button hidden.
 */
export function resolveTopologyNodeClickRouteState(
  current: HomeRouteState,
  slug: string,
  options?: { isHub?: boolean; preserveImpact?: boolean },
): HomeRouteState {
  if (current.analysisMode === "path") {
    if (!current.pathSourceSlug) {
      return selectTopologyPathRouteState(current, {
        sourceSlug: slug,
        targetSlug: null,
      });
    }
    if (slug !== current.pathSourceSlug) {
      return selectTopologyPathRouteState(current, {
        sourceSlug: current.pathSourceSlug,
        targetSlug: slug,
      });
    }
    return current;
  }
  return selectTopologyNodeRouteState(current, slug, options);
}

/**
 * The query that holds `state`, laid over `search`: the map's keys are rewritten, an empty one dropped,
 * and every key the map does not own is kept as it was.
 */
export function applyHomeRouteState(search: HomeSearch, state: HomeRouteState): HomeSearch {
  const isPath = state.analysisMode === "path";
  const text = (value: string | null) => value || undefined;
  return {
    ...search,
    [HOME_QUERY_KEYS.project]: text(state.selectedSlug),
    [HOME_QUERY_KEYS.category]: text(state.activeCategory),
    [HOME_QUERY_KEYS.hub]: text(state.focusedHubSlug),
    [HOME_QUERY_KEYS.impact]: state.impactMode === "none" ? undefined : state.impactMode,
    [HOME_QUERY_KEYS.pulse]: state.pulseMode === "all" ? undefined : state.pulseMode,
    [HOME_QUERY_KEYS.mode]: state.analysisMode === "overview" ? undefined : state.analysisMode,
    [HOME_QUERY_KEYS.pathSource]: isPath ? text(state.pathSourceSlug) : undefined,
    [HOME_QUERY_KEYS.pathTarget]: isPath ? text(state.pathTargetSlug) : undefined,
    [HOME_QUERY_KEYS.pathSourceAlias]: undefined,
    [HOME_QUERY_KEYS.pathTargetAlias]: undefined,
    [HOME_QUERY_KEYS.create]: undefined,
    [HOME_QUERY_KEYS.workbench]: state.meaningEditorIntent
      ? "edit"
      : state.createNodeIntent
        ? "create"
        : undefined,
    [HOME_QUERY_KEYS.edit]: state.meaningEditorIntent ? text(state.meaningEditParam) : undefined,
    [HOME_QUERY_KEYS.index]: state.indexState ?? undefined,
    [HOME_QUERY_KEYS.open]: state.expandedParents.length > 0 ? state.expandedParents.join(",") : undefined,
    [HOME_QUERY_KEYS.realm]: text(state.realmSlug),
    [HOME_QUERY_KEYS.recent]: serializeRecentWindowParam(state.recentWindow),
    [HOME_QUERY_KEYS.constellation]: text(state.constellationIntent),
    [HOME_QUERY_KEYS.view]: state.mapView ?? undefined,
    [HOME_QUERY_KEYS.lens]: state.lens ?? undefined,
    [HOME_QUERY_KEYS.lensPlace]: standingLensPlace(state) ?? undefined,
    [HOME_QUERY_KEYS.ask]: state.askBusinessFlow ? BUSINESS_FLOW_ASK_VALUE : state.askIntent ?? undefined,
  };
}
