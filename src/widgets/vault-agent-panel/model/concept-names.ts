import { resolveNodeAgentTarget, type KnowledgeGraphNode } from '@/entities/knowledge-graph';

export interface ConceptName {
  title: string;
  kind: string;
}

/**
 * Each concept by the name the agent uses for it (`resolveNodeAgentTarget`), with the title the
 * map shows in the screen's language. O(nodes).
 */
export function conceptNamesOf(nodes: readonly KnowledgeGraphNode[]): ReadonlyMap<string, ConceptName> {
  const names = new Map<string, ConceptName>();
  for (const node of nodes) {
    const ref = resolveNodeAgentTarget(node).ref;
    if (ref && !names.has(ref)) names.set(ref, { title: node.display ?? node.title, kind: node.kind });
  }
  return names;
}

/** A concept the map no longer holds keeps the last part of its name. */
export function conceptTitle(names: ReadonlyMap<string, ConceptName>, slug: string): string {
  const known = names.get(slug);
  if (known) return known.title;
  const cut = slug.lastIndexOf('/');
  return cut >= 0 ? slug.slice(cut + 1) : slug;
}
