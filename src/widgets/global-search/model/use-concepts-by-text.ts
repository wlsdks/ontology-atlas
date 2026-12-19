import { useMemo } from "react";
import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { TextSearch } from "@/shared/lib/vault-folder/vault-index/text-search";
import { useVaultIndexHits } from "@/shared/lib/vault-folder/vault-index/use-vault-index-hits";

/** Files asked of the index; the ones already listed by name or summary fall out of them. */
const TEXT_HITS = 20;
const TEXT_ROWS = 8;

interface ConceptsByTextInput {
  /** The open folder's path in the app; null leaves the list empty, as on the web. */
  rootPath: string | null;
  query: string;
  /** The concepts the palette may list. */
  nodes: readonly KnowledgeGraphNode[];
  /** Ids another group already lists. */
  listed: ReadonlySet<string>;
  kinds: ReadonlySet<string>;
  projectIds: ReadonlySet<string>;
}

/**
 * Concepts whose document holds the query but whose name, id and summary do not, best first, from
 * the same index the documents palette and the wiki list ask.
 */
export function useConceptsByText({
  rootPath,
  query,
  nodes,
  listed,
  kinds,
  projectIds,
}: ConceptsByTextInput): { rows: readonly KnowledgeGraphNode[]; text: TextSearch } {
  const { hits, text } = useVaultIndexHits({ rootPath, query, limit: TEXT_HITS });
  const byPath = useMemo(() => {
    const map = new Map<string, KnowledgeGraphNode>();
    if (rootPath === null) return map;
    for (const node of nodes) if (node.hasOwnDocument !== false && node.agentSlug) map.set(`${node.agentSlug}.md`, node);
    return map;
  }, [rootPath, nodes]);
  const rows = useMemo(() => {
    const rows: KnowledgeGraphNode[] = [];
    for (const { path } of hits ?? []) {
      const node = byPath.get(path);
      if (!node || listed.has(node.id)) continue;
      if (kinds.size > 0 && !kinds.has(node.kind)) continue;
      if (projectIds.size > 0 && !node.projectIds.some((id) => projectIds.has(id))) continue;
      rows.push(node);
      if (rows.length === TEXT_ROWS) break;
    }
    return rows;
  }, [hits, byPath, listed, kinds, projectIds]);
  return { rows, text };
}
