import type { DomainCensusRow, KnowledgeProjectInsight } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import { useMemo, useState } from "react";
import { createKeeper, sharesItem } from "@/shared/lib/identity/keep-if-equal";
import { buildOntologyMapGraph, keepOntologyMapGraph, type OntologyMapGraph } from "../../lib/map-canvas/map-adapter";
import { resolveCanvasSelectedSlug } from "../../lib/selection/resolve-canvas-selection";
import { clampSynthSize, type SynthShape, synthesizeEvidenceStates, synthesizeVaultGraph } from "../../lib/synth-vault/synth-vault";
import type { MapEvidence } from "@/features/vault-ontology";
import { resolveRealmNodeId, type HomeSearch } from "../route-state/url-state";

interface Projected {
  source: KnowledgeProjectInsight | null;
  graph: OntologyMapGraph;
}

/** The last graph's lists and records wherever the new one draws the same. Graphs made from two folders share no concept and are never matched. */
function keepProjected(previous: Projected, next: Projected): Projected {
  if (!previous.source || !next.source || !sharesItem(previous.source.nodes, next.source.nodes)) return next;
  return { source: next.source, graph: keepOntologyMapGraph(previous.graph, next.graph) };
}

export function useTopologyGraphProjection({
  projects,
  localGraphRoot,
  insight,
  census,
  spotlightOn,
  recentNodeIds,
  changedSlugs,
  dustySlugs,
  selectedProject,
  selectedOntologyNodeId,
  selectedSlug,
  deeplinkSourceReady,
  projectsLoaded,
  realmSlug,
  search,
}: {
  projects: readonly Project[];
  localGraphRoot: string | null;
  insight: KnowledgeProjectInsight | null;
  /** What each domain and project holds, as Rust counts it; `null` until it has. */
  census: ReadonlyMap<string, DomainCensusRow> | null;
  spotlightOn: boolean;
  recentNodeIds: ReadonlySet<string>;
  changedSlugs: ReadonlySet<string>;
  dustySlugs: ReadonlySet<string>;
  selectedProject: Project | null;
  selectedOntologyNodeId: string | null;
  selectedSlug: string | null;
  deeplinkSourceReady: boolean;
  projectsLoaded: boolean;
  realmSlug: string | null;
  /** The map's own query: `synth*` keys draw a synthetic vault for measurement. */
  search: HomeSearch;
}) {
  const projectBySlug = useMemo(
    () => new Map(projects.map((project) => [project.slug, project])),
    [projects],
  );
  const reverseDeps = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const project of projects) {
      for (const dependency of project.dependencies) {
        const dependants = result.get(dependency);
        if (dependants) dependants.push(project.slug);
        else result.set(dependency, [project.slug]);
      }
    }
    return result;
  }, [projects]);
  const hubs = useMemo(() => projects.filter((project) => project.isHub), [projects]);
  const localGraphProjects = useMemo(() => {
    if (!localGraphRoot) return projects;
    const visited = new Set<string>([localGraphRoot]);
    let frontier = [localGraphRoot];
    for (let hop = 0; hop < 2; hop += 1) {
      const next: string[] = [];
      for (const slug of frontier) {
        const project = projectBySlug.get(slug);
        if (!project) continue;
        for (const dependency of project.dependencies) {
          if (!visited.has(dependency) && projectBySlug.has(dependency)) {
            visited.add(dependency);
            next.push(dependency);
          }
        }
        for (const dependant of reverseDeps.get(slug) ?? []) {
          if (!visited.has(dependant)) {
            visited.add(dependant);
            next.push(dependant);
          }
        }
      }
      frontier = next;
      if (frontier.length === 0) break;
    }
    return projects.filter((project) => visited.has(project.slug));
  }, [localGraphRoot, projectBySlug, projects, reverseDeps]);
  const synthSize = search.synth === undefined ? null : clampSynthSize(Number(search.synth));
  const synthDependencies = search.synthDeps === "1";
  const synthShape: SynthShape = search.synthShape ?? "uniform";
  const stalePercent = search.synthEvidence === undefined ? Number.NaN : Number(search.synthEvidence);
  const synthStaleShare = Number.isFinite(stalePercent) ? Math.min(1, Math.max(0, stalePercent / 100)) : null;
  const spotlightIds = spotlightOn ? recentNodeIds : null;
  const freshChannelSlugs = spotlightOn ? recentNodeIds : changedSlugs;
  const projectedSource = useMemo(() => synthSize !== null
    ? synthesizeVaultGraph(synthSize, { dependencies: synthDependencies, shape: synthShape })
    : insight, [insight, synthDependencies, synthShape, synthSize]);
  const [keep] = useState(() => createKeeper(keepProjected));
  const graph = useMemo(() => keep({
    source: projectedSource,
    graph: projectedSource
      ? buildOntologyMapGraph(projectedSource.nodes, projectedSource.edges, { changedSlugs: freshChannelSlugs, dustySlugs, census: synthSize === null ? census : undefined })
      : { nodes: [], edges: [] },
  }).graph, [census, dustySlugs, freshChannelSlugs, keep, projectedSource, synthSize]);
  const synthEvidence = useMemo<MapEvidence | null>(() => {
    if (synthSize === null || synthStaleShare === null) return null;
    return {
      availability: "measured",
      states: synthesizeEvidenceStates(graph.nodes.map((node) => node.id), synthStaleShare),
      movedPaths: new Map(),
      stalePaths: new Map(),
    };
  }, [graph.nodes, synthSize, synthStaleShare]);
  const selectedProjectNodeId = useMemo(() => {
    if (!selectedProject) return null;
    const nodeId = `project:${selectedProject.slug}`;
    return insight?.nodes.some((node) => node.id === nodeId) ? nodeId : selectedProject.slug;
  }, [insight, selectedProject]);
  const resolvedSelectionSlug = synthSize !== null
    ? projectedSource?.nodes.find(node => node.id === selectedSlug)?.id ?? null
    : selectedProjectNodeId ?? selectedOntologyNodeId;
  const canvasSelectedSlug = resolveCanvasSelectedSlug({
    selectedSlug,
    resolvedSlug: resolvedSelectionSlug,
    sourceReady: synthSize !== null || deeplinkSourceReady,
    projectsLoaded: synthSize !== null || projectsLoaded,
    ontologyLoaded: projectedSource !== null,
  });
  const canvasSelectedGraphNode = useMemo(
    () => canvasSelectedSlug ? projectedSource?.nodes.find((node) => node.id === canvasSelectedSlug) ?? null : null,
    [canvasSelectedSlug, projectedSource],
  );
  const resolvedRealmSlug = useMemo(
    () => resolveRealmNodeId(realmSlug, (projectedSource?.nodes ?? []).map((node) => node.id)),
    [projectedSource, realmSlug],
  );
  const realmTitle = useMemo(
    () => resolvedRealmSlug ? graph.nodes.find((node) => node.id === resolvedRealmSlug)?.label ?? resolvedRealmSlug : null,
    [graph.nodes, resolvedRealmSlug],
  );

  return {
    reverseDeps,
    projectBySlug,
    hubs,
    localGraphProjects,
    spotlightIds,
    ontologyMapGraph: graph,
    synthEvidence,
    isSynthetic: synthSize !== null,
    resolvedSelectionSlug,
    canvasSelectedSlug,
    canvasSelectedGraphNode,
    resolvedRealmSlug,
    realmTitle,
  };
}
