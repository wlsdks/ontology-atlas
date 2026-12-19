import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { isProjectConcept } from "./project-to-check";
import { nameOrder } from "@/shared/lib/locale-text/text-order";

export interface ProjectChangedRow {
  id: string;
  name: string;
  kind: string;
  /** 0 means today. */
  agoDays: number;
}

export interface ProjectChanged {
  /** Newest first, ties by name. */
  rows: ProjectChangedRow[];
  total: number;
  changedIds: ReadonlySet<string>;
}

/**
 * The map's recent-change lens (`useAdaptiveRecentChanges`), narrowed to one project's concepts;
 * the window is the lens's own, so the page and the map INDEX name the same days.
 */
export function buildProjectChanged(
  lensRows: readonly { id: string; agoDays: number }[],
  nodes: readonly KnowledgeGraphNode[],
  projectSlug: string,
  locale: string,
): ProjectChanged {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const rows: ProjectChangedRow[] = [];
  for (const lensRow of lensRows) {
    const node = nodeById.get(lensRow.id);
    if (!node || !isProjectConcept(node, projectSlug)) continue;
    rows.push({ id: node.id, name: node.display ?? node.title, kind: node.kind, agoDays: lensRow.agoDays });
  }
  const byName = nameOrder(locale);
  rows.sort((a, b) => a.agoDays - b.agoDays || byName(a.name, b.name));
  return { rows, total: rows.length, changedIds: new Set(rows.map((row) => row.id)) };
}
