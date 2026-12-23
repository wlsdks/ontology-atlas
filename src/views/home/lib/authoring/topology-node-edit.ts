import {
  type KnowledgeGraphNode,
  resolveNodeAgentTarget,
  resolveNodeDocument,
  resolveOntologyBuilderNodeSlug,
  resolveOntologyBuilderNodeSlugFromGraphId,
} from "@/entities/knowledge-graph";

/**
 * A map-written relation names a node by its document slug, the spelling MCP writes
 * (`domains/agent-access`). Both map writers call this, or one relation reaches disk in two
 * spellings. `ontology/` is the bundled manifest's root segment, not part of any vault address.
 */
export function resolveNodeVaultRef(node: KnowledgeGraphNode): string {
  const target = resolveNodeAgentTarget(node);
  return (target.ref ?? resolveOntologyBuilderNodeSlug(node)).replace(/^ontology\//, "");
}

/**
 * The address a concept named only by other documents gets when a person writes it, or null when the
 * name they wrote is not one a new document would answer to (a code path, a project).
 */
export function resolveUnwrittenNodeSlug(node: KnowledgeGraphNode): string | null {
  const ref = node.hasOwnDocument === false ? node.ref?.trim() : null;
  if (!ref) return null;
  const slug = resolveOntologyBuilderNodeSlugFromGraphId(node.id);
  const [folder, tail, ...deeper] = slug.split("/");
  if (!folder || !tail || deeper.length > 0 || !/^[\p{Ll}\p{Lo}\p{N}-]+$/u.test(tail)) return null;
  return ref === slug || ref === tail ? slug : null;
}

/**
 * The document standing where a concept named only by other documents would have its own: a file
 * that does not read as a concept. Null when there is none, so one can be made.
 */
export function resolveUnreadableDocument(node: KnowledgeGraphNode, docs: readonly { slug: string }[]): string | null {
  if (node.hasOwnDocument !== false) return null;
  const named = [node.ref?.trim(), resolveUnwrittenNodeSlug(node)];
  return docs.find(({ slug }) => named.includes(slug))?.slug ?? null;
}

export interface TopologyNodeEditTarget {
  vaultSlug: string;
  mtime: number | undefined;
  frontmatter: Record<string, unknown>;
}

interface VaultDocLite {
  slug: string;
  mtime?: number;
  frontmatter?: Record<string, unknown>;
}

/**
 * The node's own document, the only one its panel may write or delete. Null for a concept another
 * document only names (its `evidenceIds[0]` is that other document), the static demo or no vault.
 */
export function resolveTopologyNodeEditTarget(
  node: Pick<KnowledgeGraphNode, "evidenceIds" | "hasOwnDocument">,
  docs: readonly VaultDocLite[],
): TopologyNodeEditTarget | null {
  const slug = resolveNodeDocument(node).ownSlug;
  if (!slug) return null;
  const doc = docs.find((d) => d.slug === slug);
  if (!doc) return null;
  return {
    vaultSlug: doc.slug,
    mtime: doc.mtime,
    frontmatter: doc.frontmatter ?? {},
  };
}
