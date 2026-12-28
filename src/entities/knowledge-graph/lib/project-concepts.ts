import type { KnowledgeGraphNode } from "../model/knowledge-graph";

export function isProjectConcept(node: Pick<KnowledgeGraphNode, "id" | "projectIds">, projectSlug: string): boolean {
  return node.projectIds.includes(projectSlug) || node.id === `project:${projectSlug}`;
}

/**
 * When a project last changed: the newest change among its own document and those its concepts come
 * from, since a project changed when anything it holds did. `dates` gives each document's own.
 * `null` where none is readable. O(concepts).
 */
export function projectChangedAtMs(
  project: { slug: string; noteSlug: string; updatedAt: Date | string },
  nodes: readonly Pick<KnowledgeGraphNode, "id" | "projectIds" | "evidenceIds">[],
  dates: ReadonlyMap<string, string>,
): number | null {
  const times: (Date | string | undefined)[] = [dates.get(project.noteSlug) ?? project.updatedAt];
  for (const node of nodes) {
    const source = node.evidenceIds[0];
    if (source !== undefined && isProjectConcept(node, project.slug)) times.push(dates.get(source));
  }
  let latest: number | null = null;
  for (const time of times) {
    const at = time === undefined ? Number.NaN : new Date(time).getTime();
    if (!Number.isNaN(at) && (latest === null || at > latest)) latest = at;
  }
  return latest;
}
