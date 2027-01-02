import type { useTopologyPreferences } from "./use-topology-preferences";
import type { useTopologyRouteControls } from "./route-state/use-topology-route-controls";

import { useArrivingVaultIdentityScope, useDocumentDraftScope, useLocalVault, useSummaryFreshness, useVaultSessionIdentityScope } from "@/entities/vault-session";
import { docsVaultAddress, documentNow, type VaultDoc } from "@/entities/docs-vault";
import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { useNavigate } from "@tanstack/react-router";
import { useProjects } from "@/features/project-data-source";
import { useAdaptiveRecentChanges, useArrivingOntologyInsight, useChangesSinceBaseline, useOntologyInsight, useOpenVaultRevisionState, useRecentNotes, useVaultConceptGaps, useVaultDocDates, useVaultDocFileDates } from "@/features/vault-ontology";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { createKeeper, keepEqualSet } from "@/shared/lib/identity/keep-if-equal";
import { useToast } from "@/shared/ui";
import { useLocale, useTranslations } from "use-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { followRenamedPlaces } from "../lib/selection/follow-renamed-places";
import { resolveDeeplinkMissDecision } from "../lib/selection/deeplink-miss-notice";
import { resolveTopologySelectedOntologyNode } from "../lib/selection/resolve-topology-selected-node";
import { deriveDustySlugs } from "../lib/map-canvas/topology-dusty";
import { useSelectedDocumentLoss } from "./use-selected-document-loss";
import { clearVaultScopedRouteState, parseExpandedParentsParam, resolveRealmNodeId } from "./route-state/url-state";
import { isRestoredPlaceValue, restoredPlace } from "@/shared/lib/navigation/last-place-store";
import { buildSpotlightFitSignature, useSpotlightFitTransition } from "./map-canvas/use-spotlight-fit-transition";
import { deadline } from "@/shared/lib/scheduling/delays";
const DEEPLINK_MISS_GRACE_MS = 4000;
interface Options {
  recentWindow: import("./route-state/url-state").HomeRouteState["recentWindow"];
  pathSourceSlug: string | null;
  pathTargetSlug: string | null;
  expandedParents: readonly string[];
  realmSlug: string | null;
  expandAllActive: boolean;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  selectedSlug: string | null;
  projectsQuery: ReturnType<typeof useProjects>;
  toast: ReturnType<typeof useToast>;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "t">;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "selectedProject">;
}
const NO_NOTES: readonly string[] = [];
const NO_DOCUMENTS: readonly VaultDoc[] = [];

export function useTopologyVaultReadModel({
  recentWindow, pathSourceSlug, pathTargetSlug, expandedParents, realmSlug, expandAllActive, setRouteState,
  selectedSlug, projectsQuery, toast, topologyRouteControls, topologyPreferences
}: Options) {
  const { selectedProject } = topologyRouteControls;
  const { t } = topologyPreferences;

  const vault = useLocalVault("agentWork", "agentActivityStatus", "agentConfigStatus", "example", "fileHandles", "handle", "isReloadingSameVault", "manifest", "mapAnalysisRecord", "openedInsidePickedFolder", "partialTotal", "restoreAttempted", "selfEditTimestamps", "shownHandle", "status");
  const tAgent = useTranslations("vaultAgentPanel");
  const arrivingInsight = useArrivingOntologyInsight();
  const { insight: settledInsight } = useOntologyInsight();
  const ontologyInsight = arrivingInsight ?? settledInsight;
  const language = useLocale();
  // A folder still being read has no revision Rust can be asked about.
  const revision = useOpenVaultRevisionState(arrivingInsight ? null : settledInsight);
  const heldGraph = useMemo(
    () => (revision.status === "acknowledged" ? { ...revision.revision.identity, language } : null),
    [revision, language],
  );
  const { index: docFreshnessIndex, reading: docDatesReading } = useVaultDocDates();
  // File dates, not commits, answer whether the document on screen changed since it opened
  // (conflict baseline).
  const docFileDateIndex = useVaultDocFileDates();
  // A numeric `?recent=` pins the window; "auto" and off use the adaptive ramp. Map and INDEX
  // share this hook.
  const spotlightOn = recentWindow !== null;
  // Fits the camera only on a new path or expand-all: the map reads `spotlightIds` every frame, so an
  // event token is needed, or every frame steals the view. The recent changes light the map the person
  // is looking at and move nothing.
  const spotlightFitToken = useSpotlightFitTransition(
    buildSpotlightFitSignature({
      pathSourceSlug,
      pathTargetSlug,
      expandAllActive,
    }),
  );
  const recentChanges = useAdaptiveRecentChanges(
    spotlightOn && recentWindow !== "auto" ? recentWindow : undefined,
  );
  // With no folder loaded the chip opens a folder dialog, since waiting never produces a change;
  // in a user's folder zero means nothing to show, so the chip stays disabled with its tooltip.
  const [recentNeedsVaultOpen, setRecentNeedsVaultOpen] = useState(false);
  const [needsVaultReason, setNeedsVaultReason] = useState<"createNeedsVault" | "editNeedsVault" | null>(null);
  const spotlightNeedsVault = vault.status !== 'loaded';
  const handleToggleSpotlight = useCallback(() => {
    if (spotlightNeedsVault) {
      setRecentNeedsVaultOpen(true);
      return;
    }
    setRouteState((current) => ({
      ...current,
      recentWindow: current.recentWindow === null ? "auto" : null,
    }));
  }, [spotlightNeedsVault, setRouteState, setRecentNeedsVaultOpen]);
  const [updatedAgoNowMs] = useState(() => Date.now());
  // A pinned baseline makes nodes changed since it pulse, matching the change panel during a
  // review.
  const ontologyChanges = useChangesSinceBaseline();
  // Git answers after every save with new dates; a set naming the same concepts stays the same set.
  const [keepChanged] = useState(() => createKeeper<ReadonlySet<string>>(keepEqualSet));
  const [keepDusty] = useState(() => createKeeper<ReadonlySet<string>>(keepEqualSet));
  const changedSlugs = useMemo(() => keepChanged(new Set(ontologyChanges?.touched)), [keepChanged, ontologyChanges]);
  const dustySlugs = useMemo(
    () => keepDusty(deriveDustySlugs(ontologyInsight?.nodes ?? [], docFreshnessIndex, updatedAgoNowMs)),
    [keepDusty, ontologyInsight, docFreshnessIndex, updatedAgoNowMs],
  );
  const foundOntologyNode = useMemo(() => {
    if (!selectedSlug || selectedProject) return null;
    if (!ontologyInsight) return null;
    return resolveTopologySelectedOntologyNode(selectedSlug, ontologyInsight.nodes);
  }, [selectedSlug, selectedProject, ontologyInsight]);
  // Only the selected concept's panel and its Ask button read these two.
  const recentNotes = useRecentNotes(foundOntologyNode !== null) ?? NO_NOTES;
  const vaultConceptGaps = useVaultConceptGaps(foundOntologyNode !== null);
  // The one place `?p=` resolves, so the one place that reports a miss, once per distinct
  // slug. `resolveDeeplinkMissDecision` decides when: a bare slug waits for projects, but
  // only `DEEPLINK_MISS_GRACE_MS`.
  const deeplinkMissNotifiedRef = useRef<string | null>(null);
  /**
   * Clears vault-scoped URL state when the vault changes, or `?p=` and `?pathFrom=` name nodes that
   * are not here. First mount is skipped: a `?p=` then was handed over and the miss toast reports
   * it honestly. The toast's once-only memory clears too, or returning A->B->A stays silent for a
   * truly missing slug.
   */
  const arrivingIdentity = useArrivingVaultIdentityScope();
  const sessionIdentity = useVaultSessionIdentityScope();
  const vaultIdentity = arrivingIdentity ?? sessionIdentity;
  const vaultIdentityRef = useRef<string | null>(null);
  /**
   * The miss toast and the canvas focus read this same signal, or one focuses a ghost while the
   * other says missing.
   */
  const deeplinkSourceReady =
    vault.restoreAttempted &&
    (vault.status === "idle" || vault.status === "loaded");
  // The list the concepts were read from, so a file is never "there" a moment after it left.
  const documents = vault.manifest?.docs ?? NO_DOCUMENTS;
  const [fullDetailSlug, setFullDetailSlug] = useState<string | null>(null);
  /** The selection just left for the renamed document's own, which this commit's effects still read. */
  const leftForRenamedRef = useRef<string | null>(null);
  const follow = useCallback((slug: string) => {
    const node = ontologyInsight?.nodes.find((concept) => resolveNodeDocument(concept).ownSlug === slug);
    if (!node) return false;
    leftForRenamedRef.current = selectedSlug;
    setFullDetailSlug((open) => (open === null ? null : node.id));
    setRouteState((current) => ({ ...current, selectedSlug: node.id }), { replace: true });
    return true;
  }, [ontologyInsight, selectedSlug, setRouteState]);
  const navigate = useNavigate({ from: "/$locale" });
  const draftScope = useDocumentDraftScope();
  const openDocument = useCallback((slug: string) => void navigate(docsVaultAddress({ slug })), [navigate]);
  const { keptNode, documentLost, documentGone, expectRemoval } = useSelectedDocumentLoss({
    selectedSlug, found: foundOntologyNode, folder: vaultIdentity, draftScope, ready: deeplinkSourceReady && ontologyInsight !== null, documents,
    openPage: fullDetailSlug, follow, openDocument, toast, t,
  });
  const selectedOntologyNode = keptNode ?? foundOntologyNode;
  /** The concept this screen wrote last, selected before the folder is read again; a new object for each writing. */
  const [justMade, setJustMade] = useState<{ id: string } | null>(null);
  const expectMade = useCallback((id: string) => setJustMade({ id }), []);
  /**
   * The first render reads a `sample:` identity before restore; recording it would make the restore
   * look like a vault switch and erase the arrival deep link. Only values seen
   * after `deeplinkSourceReady` count.
   */
  useEffect(() => {
    if (!deeplinkSourceReady) return;
    const previous = vaultIdentityRef.current;
    vaultIdentityRef.current = vaultIdentity;
    if (previous === null || previous === vaultIdentity) return;
    deeplinkMissNotifiedRef.current = null;
    setRouteState(clearVaultScopedRouteState, { replace: true });
  }, [deeplinkSourceReady, vaultIdentity, setRouteState]);
  // The person's own folder on screen, whose last place a relaunch may have put on the address; a
  // folder still being read is not yet the one a move on the map belongs to.
  const placeRoot = !vault.example && vault.shownHandle ? getTauriVaultRootPath(vault.shownHandle) ?? null : null;
  const resolvedSlugRef = useRef<string | null>(null);
  const isSelectionFound = Boolean(selectedOntologyNode ?? selectedProject);
  /** The address as it was left before a file it names was renamed elsewhere in the app. */
  const renamedPlaces = useMemo(() => {
    if (!deeplinkSourceReady || !ontologyInsight) return null;
    const { nodes } = ontologyInsight;
    const ids = nodes.map((node) => node.id);
    return followRenamedPlaces({ selectedSlug, expandedParents, realmSlug, pathSourceSlug, pathTargetSlug }, (slug) => {
      const now = documentNow(draftScope, slug);
      if (now === null || (slug === selectedSlug && isSelectionFound) || resolveRealmNodeId(slug, ids) !== null) return null;
      return nodes.find((node) => resolveNodeDocument(node).ownSlug === now)?.id ?? null;
    });
  }, [deeplinkSourceReady, draftScope, expandedParents, isSelectionFound, ontologyInsight, pathSourceSlug, pathTargetSlug, realmSlug, selectedSlug]);
  useEffect(() => {
    if (renamedPlaces) setRouteState((current) => ({ ...current, ...renamedPlaces }), { replace: true });
  }, [renamedPlaces, setRouteState]);
  useEffect(() => {
    if (renamedPlaces) return;
    if (selectedSlug !== null && leftForRenamedRef.current === selectedSlug) return;
    leftForRenamedRef.current = null;
    if (selectedSlug && (selectedOntologyNode || selectedProject)) resolvedSlugRef.current = selectedSlug;
    const decision = resolveDeeplinkMissDecision({
      selectedSlug,
      hasOntologyMatch: Boolean(selectedOntologyNode),
      hasProjectMatch: Boolean(selectedProject),
      projectsLoaded: projectsQuery.loaded,
      sourceReady: deeplinkSourceReady,
      // A selection the last place restored was the person's own, not a link to report: it leaves quietly.
      resolvedBefore: selectedSlug !== null && (resolvedSlugRef.current === selectedSlug || isRestoredPlaceValue(placeRoot, "p", selectedSlug)),
      justMade: selectedSlug !== null && justMade?.id === selectedSlug,
    });
    if (decision.action === "none") return;
    if (decision.action === "deselect") {
      resolvedSlugRef.current = null;
      setRouteState({ selectedSlug: null }, { replace: true });
      return;
    }
    if (!selectedSlug || deeplinkMissNotifiedRef.current === selectedSlug) return;

    const notify = () => {
      deeplinkMissNotifiedRef.current = selectedSlug;
      toast.show(t("deeplinkNotFound", { query: selectedSlug }), "error");
    };

    if (decision.action === "notify-now") {
      notify();
      return;
    }

    // Bounded wait; cancelled and re-decided when the deps change first.
    const timer = deadline(notify, DEEPLINK_MISS_GRACE_MS);
    return () => timer();
  }, [
    selectedSlug,
    projectsQuery.loaded,
    ontologyInsight,
    selectedProject,
    selectedOntologyNode,
    deeplinkSourceReady,
    setRouteState,
    toast,
    t,
    placeRoot,
    justMade?.id,
    renamedPlaces,
  ]);
  /*
   * The rest of a restored place, checked once the whole folder is read: an expanded parent, a realm
   * or a path end the folder no longer holds leaves the address alone and quietly, and the rest stays.
   */
  const placeCheckedRef = useRef<string | null>(null);
  useEffect(() => {
    if (renamedPlaces || !placeRoot || placeCheckedRef.current === placeRoot || !deeplinkSourceReady || vault.status !== "loaded" || !settledInsight) return;
    placeCheckedRef.current = placeRoot;
    const restored = restoredPlace(placeRoot);
    const nodes = settledInsight.nodes;
    const present = (slug: string) => resolveTopologySelectedOntologyNode(slug, nodes) !== null;
    const restoredOpen = new Set(parseExpandedParentsParam(restored.open));
    const keptOpen = expandedParents.filter((slug) => !restoredOpen.has(slug) || present(slug));
    const realmGone = realmSlug !== null && realmSlug === restored.realm && resolveRealmNodeId(realmSlug, nodes.map((node) => node.id)) === null;
    const pathGone =
      pathSourceSlug !== null && pathTargetSlug !== null &&
      pathSourceSlug === restored.pathFrom && pathTargetSlug === restored.pathTo &&
      !(present(pathSourceSlug) && present(pathTargetSlug));
    if (keptOpen.length === expandedParents.length && !realmGone && !pathGone) return;
    setRouteState((current) => ({
      ...current,
      expandedParents: keptOpen,
      ...(realmGone ? { realmSlug: null } : {}),
      ...(pathGone ? { pathSourceSlug: null, pathTargetSlug: null, analysisMode: "overview" as const } : {}),
    }), { replace: true });
  }, [renamedPlaces, placeRoot, deeplinkSourceReady, vault.status, settledInsight, expandedParents, realmSlug, pathSourceSlug, pathTargetSlug, setRouteState]);
  // Tauri vault path; `null` for a web handle, where the history tile degrades to the session
  // changeset.
  const gitVaultPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  // Summary nodes whose description lags their membership. Empty in the browser, which has no Git
  // history.
  const summaryFreshnessCandidates = useMemo(
    () =>
      (ontologyInsight?.nodes ?? [])
        // `agentSlug` is the vault-root address `summary_freshness` resolves; `evidenceIds[0]`
        // can carry the sample's extra segment or another node's file.
        .filter((node) => node.hasOwnDocument !== false && Boolean(node.agentSlug))
        .map((node) => ({ slug: node.agentSlug as string, kind: node.kind })),
    [ontologyInsight],
  );
  const { verdicts: summaryFreshness, unavailable: summaryHistoryUnavailable, cutShort: summaryHistoryCut } = useSummaryFreshness(gitVaultPath ?? undefined, summaryFreshnessCandidates);
  const handoffSource: "loaded-vault" | "read-only-sample" =
    vault.status === "loaded" ? "loaded-vault" : "read-only-sample";
  return {
    vault, selectedOntologyNode, ontologyInsight, heldGraph, setNeedsVaultReason, recentChanges, recentNotes, docFreshnessIndex,
    docFileDateIndex, docDatesReading, updatedAgoNowMs, spotlightOn, changedSlugs, dustySlugs, deeplinkSourceReady, handoffSource, vaultIdentity,
    gitVaultPath, placeRoot, documentLost, documentGone, fullDetailSlug, setFullDetailSlug, expectRemoval, expectMade, justMade, tAgent, vaultConceptGaps, handleToggleSpotlight, spotlightNeedsVault,
    spotlightFitToken, recentNeedsVaultOpen, setRecentNeedsVaultOpen,
    needsVaultReason, summaryFreshness, summaryHistoryUnavailable, summaryHistoryCut
  } as const;
}
