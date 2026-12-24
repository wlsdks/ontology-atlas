import type { DomainCensusRow, KnowledgeProjectInsight } from "@/entities/knowledge-graph";
import type { Project } from "@/entities/project";
import { useLayoutEffect, useMemo, useState } from "react";
import { createKeeper, sharesItem } from "@/shared/lib/identity/keep-if-equal";
import { buildOntologyMapGraph, keepOntologyMapGraph, type OntologyMapGraph } from "../../lib/map-canvas/map-adapter";
import { resolveCanvasSelectedSlug } from "../../lib/selection/resolve-canvas-selection";
import { holdMapGraph, mapGraphsNamed, type HeldMapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { useMapModel } from "@/widgets/ontology-map";
import { resolveRealmNodeId } from "../route-state/url-state";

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
  heldGraph,
  census,
  spotlightOn,
  recentNodeIds,
  changedSlugs,
  dustySlugs,
  selectedProject,
  selectedOntologyNodeId,
  relationOpenedFromId,
  selectedSlug,
  deeplinkSourceReady,
  projectsLoaded,
  realmSlug,
}: {
  projects: readonly Project[];
  localGraphRoot: string | null;
  insight: KnowledgeProjectInsight | null;
  /** The folder Rust holds `insight` as; `null` while the folder is read or when no app holds it. */
  heldGraph: HeldMapGraph | null;
  /** What each domain and project holds, as Rust counts it; `null` until it has. */
  census: ReadonlyMap<string, DomainCensusRow> | null;
  spotlightOn: boolean;
  recentNodeIds: ReadonlySet<string>;
  changedSlugs: ReadonlySet<string>;
  dustySlugs: ReadonlySet<string>;
  selectedProject: Project | null;
  selectedOntologyNodeId: string | null;
  /** The concept whose line is being read: its map stays as it is while the relation's panel stands. */
  relationOpenedFromId: string | null;
  selectedSlug: string | null;
  deeplinkSourceReady: boolean;
  projectsLoaded: boolean;
  realmSlug: string | null;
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
  const spotlightIds = spotlightOn ? recentNodeIds : null;
  const freshChannelSlugs = spotlightOn ? recentNodeIds : changedSlugs;
  const [keep] = useState(() => createKeeper(keepProjected));
  const graph = useMemo(() => keep({
    source: insight,
    graph: insight
      ? buildOntologyMapGraph(insight.nodes, insight.edges, { changedSlugs: freshChannelSlugs, dustySlugs, census })
      : { nodes: [], edges: [] },
  }).graph, [census, dustySlugs, freshChannelSlugs, insight, keep]);
  // Named as the list is made: the map's effects ask about it before any effect here would run.
  if (heldGraph && graph.nodes.length > 0) holdMapGraph(graph.nodes, heldGraph);
  // The map below names its own lists in the same render; by this layout effect every list is named.
  useLayoutEffect(() => { mapGraphsNamed(); });
  const mapModel = useMapModel(graph.nodes, graph.edges);
  const selectedProjectNodeId = useMemo(() => {
    if (!selectedProject) return null;
    const nodeId = `project:${selectedProject.slug}`;
    return insight?.nodes.some((node) => node.id === nodeId) ? nodeId : selectedProject.slug;
  }, [insight, selectedProject]);
  const resolvedSelectionSlug = selectedProjectNodeId ?? selectedOntologyNodeId;
  const canvasSelectedSlug = resolveCanvasSelectedSlug({
    selectedSlug,
    resolvedSlug: resolvedSelectionSlug ?? relationOpenedFromId,
    sourceReady: deeplinkSourceReady,
    projectsLoaded,
    ontologyLoaded: insight !== null,
  });
  const canvasSelectedGraphNode = useMemo(
    () => canvasSelectedSlug ? insight?.nodes.find((node) => node.id === canvasSelectedSlug) ?? null : null,
    [canvasSelectedSlug, insight],
  );
  const resolvedRealmSlug = useMemo(
    () => resolveRealmNodeId(realmSlug, (insight?.nodes ?? []).map((node) => node.id)),
    [insight, realmSlug],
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
    mapModel,
    resolvedSelectionSlug,
    canvasSelectedSlug,
    canvasSelectedGraphNode,
    resolvedRealmSlug,
    realmTitle,
  };
}
