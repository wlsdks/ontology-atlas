import type { useTopologyGraphProjection } from "./use-topology-graph-projection";
import type { useTopologyRouteControls } from "../route-state/use-topology-route-controls";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { resolveNodeDocument } from "@/entities/knowledge-graph";
import { type ConstellationCandidate } from "@/features/saved-constellations";
import { resolveContainsParents } from "@/widgets/ontology-map";
import { useEffect, useMemo, useRef, useState } from "react";
import { deriveDeeplinkAncestorExpansion } from "../route-state/url-state";
import { deriveSpotlightLens } from "./spotlight-lens";

interface Options {
  routeState: import("@/views/home/model/route-state/url-state").HomeRouteState;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "expandedParentSet" | "selectedProject">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "ontologyMapGraph" | "spotlightIds" | "canvasSelectedSlug">;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "vault" | "ontologyInsight">;
  foldsApply: boolean;
}
export function useTopologyExplorationLenses({ routeState, setRouteState, topologyVaultReadModel, topologyGraphProjection, topologyRouteControls, foldsApply }: Options) {
  const { vault, ontologyInsight } = topologyVaultReadModel;
  const { ontologyMapGraph, spotlightIds, canvasSelectedSlug } = topologyGraphProjection;
  const { expandedParentSet, selectedProject } = topologyRouteControls;

  const constellationCandidates = useMemo<ConstellationCandidate[]>(() => {
    if (vault.status !== 'loaded' || !vault.manifest || !ontologyInsight) return [];
    const insightById = new Map(ontologyInsight.nodes.map((node) => [node.id, node]));
    const docsBySlug = new Map(vault.manifest.docs.map((document) => [document.slug, document]));
    const parents = resolveContainsParents(ontologyMapGraph.edges);
    const mapNodes = new Map(ontologyMapGraph.nodes.map((node) => [node.id, node]));
    const domainOf = (id: string): string | undefined => {
      const seen = new Set([id]);
      for (let at = parents.get(id); at !== undefined && !seen.has(at); at = parents.get(at)) {
        const holder = mapNodes.get(at);
        if (holder?.kind === 'domain') return holder.label;
        seen.add(at);
      }
      return undefined;
    };
    return ontologyMapGraph.nodes.flatMap((mapNode) => {
      const insightNode = insightById.get(mapNode.id);
      const ownSlug = insightNode ? resolveNodeDocument(insightNode).ownSlug : null;
      const document = ownSlug ? docsBySlug.get(ownSlug) : null;
      if (!document || typeof document.frontmatter.uid !== 'string') return [];
      const uid = document.frontmatter.uid;
      const mergedUids = Array.isArray(document.frontmatter.merged_uids)
        ? document.frontmatter.merged_uids.filter((value): value is string => typeof value === 'string')
        : [];
      return [{
        uid,
        mergedUids,
        mapId: mapNode.id,
        lastKnownPath: document.path,
        label: mapNode.label,
        kind: mapNode.kind,
        domain: mapNode.kind === 'domain' ? undefined : domainOf(mapNode.id),
      }];
    });
  }, [ontologyInsight, ontologyMapGraph.edges, ontologyMapGraph.nodes, vault]);
  const [activeConstellation, setActiveConstellation] = useState<{
    id: string;
    memberSlugs: ReadonlySet<string>;
  } | null>(null);
  const routedConstellation =
    activeConstellation?.id === routeState.constellationIntent ? activeConstellation : null;
  const [constellationFitToken, setConstellationFitToken] = useState(0);

  // Derived from `?recent=` without touching `?open=`, so links stay reproducible and lens-off
  // restores the user's own.
  const spotlightLens = useMemo(() => {
    if (!spotlightIds || spotlightIds.size === 0 || ontologyMapGraph.edges.length === 0) return null;
    return deriveSpotlightLens(spotlightIds, resolveContainsParents(ontologyMapGraph.edges), expandedParentSet);
  }, [spotlightIds, ontologyMapGraph, expandedParentSet]);
  const spotlightExpandedParents = spotlightLens?.expandedParents ?? null;
  const spotlightLitIds = spotlightLens?.litIds ?? spotlightIds;

  // The canvas wants a node id; project deep links send a bare slug, so projects resolve through
  // the same rule. Without a node the bare slug is kept and the canvas drops it to "nothing
  // selected". A selection confirmed to exist
  // (`../lib/selection/resolve-canvas-selection.ts`): `canvasSelectedSlug` holds the raw slug while
  // undecided, so anything that writes a permanent record, like the first-visit hint, reads this.
  const drawerProject = selectedProject;

  // A hand-typed bare `?realm=` slug is promoted to its canonical id; null hides the chip.

  // Derives the collapsed ancestors of a `?p=` target into `open=`, at most once per slug (ref
  // guard), so a parent the user collapses later stays collapsed. With zero edges the ref stays
  // unset to retry. The flat overview folds nothing, so only a realm or a 3D view asks for it.
  const deeplinkExpandedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!canvasSelectedSlug || !foldsApply) return;
    if (deeplinkExpandedForRef.current === canvasSelectedSlug) return;
    if (ontologyMapGraph.edges.length === 0) return;
    const parentOf = resolveContainsParents(ontologyMapGraph.edges);
    deeplinkExpandedForRef.current = canvasSelectedSlug;
    // `replace`: normalising the arrival link must not add a Back entry the user never made.
    setRouteState((current) => {
      const nextExpanded = deriveDeeplinkAncestorExpansion(
        canvasSelectedSlug,
        parentOf,
        current.expandedParents,
      );
      if (nextExpanded.length === current.expandedParents.length) return current;
      return { ...current, expandedParents: nextExpanded };
    }, { replace: true });
  }, [canvasSelectedSlug, ontologyMapGraph, setRouteState, foldsApply]);
  return {
    routedConstellation, setActiveConstellation, drawerProject, constellationCandidates,
    setConstellationFitToken, constellationFitToken, spotlightExpandedParents, spotlightLitIds
  };
}
