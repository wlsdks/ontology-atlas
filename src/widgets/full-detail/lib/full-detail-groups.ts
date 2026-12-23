/**
 * Full-detail role groups, uncapped: contains, usedBy, dependsOn, belongsTo and related. The two
 * directions hold what the map counts as a dependency; a broader concept is one of the related.
 * Built from `buildConnections`, with no forked edge scan.
 */
import {
  buildConnections,
  groupConnectionsByRole,
  type ConnectionSourceEdge,
  type ConnectionSourceNode,
  type DatasheetConnection,
} from "@/entities/knowledge-graph";

export interface FullDetailConnectionRow {
  id: string;
  title: string;
  kind: string;
  childCount: number;
  fresh: boolean;
}

export interface FullDetailGroupView {
  rows: FullDetailConnectionRow[];
  total: number;
}

export interface FullDetailDomainLink {
  id: string;
  title: string;
  links: number;
}

export interface FullDetailGroups {
  contains: FullDetailGroupView;
  usedBy: FullDetailGroupView;
  dependsOn: FullDetailGroupView;
  belongsTo: FullDetailGroupView;
  related: FullDetailGroupView;
  domainLevel?: { usedBy: FullDetailDomainLink[]; needs: FullDetailDomainLink[] } | null;
}

/** A relation that names no dependency, as the map and its panel read it. */
const namesNoDependency = (row: DatasheetConnection) => (row.relationTypes ?? [row.relationType]).every((type) => type === "is_a");

/**
 * O(E) counts of authored containment edges, including unresolved children and duplicate edges.
 */
function containmentChildCounts(
  edges: readonly ConnectionSourceEdge[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const edge of edges) {
    const parentId = edge.type === "contains" ? edge.from : edge.type === "belongs_to" ? edge.to : null;
    if (parentId !== null) counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  }
  return counts;
}

export function buildFullDetailGroups(
  nodeId: string,
  nodes: readonly ConnectionSourceNode[],
  edges: readonly ConnectionSourceEdge[],
  changedIds?: ReadonlySet<string>,
): FullDetailGroups {
  // The role split and per-bucket dedup live in the shared `groupConnectionsByRole`, so the compact
  // popover shows the same numbers; this adds `childCount` and `fresh` per row.
  const connections = buildConnections(nodeId, nodes, edges);
  const grouped = groupConnectionsByRole(connections);
  const childCounts = containmentChildCounts(edges);

  const toRow = (connection: DatasheetConnection): FullDetailConnectionRow => ({
    id: connection.id,
    title: connection.title,
    kind: connection.kind,
    childCount: childCounts.get(connection.id) ?? 0,
    fresh: changedIds?.has(connection.id) ?? false,
  });

  const toView = (
    connections: readonly DatasheetConnection[],
  ): FullDetailGroupView => {
    const rows = connections.map(toRow);
    return { rows, total: rows.length };
  };

  const relatedIds = new Set(grouped.related.map((row) => row.id));
  const broader = [...grouped.dependsOn, ...grouped.usedBy].filter((row) => namesNoDependency(row) && !relatedIds.has(row.id));
  return {
    contains: toView(grouped.contains),
    usedBy: toView(grouped.usedBy.filter((row) => !namesNoDependency(row))),
    dependsOn: toView(grouped.dependsOn.filter((row) => !namesNoDependency(row))),
    belongsTo: toView(grouped.belongsTo),
    related: toView([...grouped.related, ...broader]),
  };
}
