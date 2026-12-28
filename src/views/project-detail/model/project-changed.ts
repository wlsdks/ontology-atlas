import { isProjectConcept, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";
import { nameOrder } from "@/shared/lib/locale-text/text-order";

export interface ProjectChangedRow {
  id: string;
  name: string;
  kind: string;
  /** Calendar days; 0 means today. */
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
  lensRows: readonly { id: string; changedAtMs: number }[],
  nodes: readonly KnowledgeGraphNode[],
  projectSlug: string,
  locale: string,
  nowMs: number,
): ProjectChanged {
  const nodeById = new Map(nodes.map((node) => [node.id, node] as const));
  const rows: ProjectChangedRow[] = [];
  for (const lensRow of lensRows) {
    const node = nodeById.get(lensRow.id);
    if (!node || !isProjectConcept(node, projectSlug)) continue;
    rows.push({ id: node.id, name: node.display ?? node.title, kind: node.kind, agoDays: Math.max(0, calendarDaysBetween(lensRow.changedAtMs, nowMs)) });
  }
  const byName = nameOrder(locale);
  rows.sort((a, b) => a.agoDays - b.agoDays || byName(a.name, b.name));
  return { rows, total: rows.length, changedIds: new Set(rows.map((row) => row.id)) };
}
