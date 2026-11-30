import { useEffect, useMemo, useRef, useState } from "react";
import { isGraphDrawnKind, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import type { OpenVaultRevision } from "@/features/vault-ontology";
import { NODE_KINDS, type NodeKind, type SearchReply } from "@/shared/lib/open-vault/open-vault-protocol";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { searchOpenVault } from "@/shared/lib/open-vault/tauri-open-vault";
import { matchOntologyNodes, type OntologySearchPage } from "../lib/match";

/** The kinds the map draws, which a search without a kind filter keeps to. */
const DRAWN_KINDS: readonly NodeKind[] = NODE_KINDS.filter((kind) => isGraphDrawnKind(kind));

/** Rust numbers search requests per open and refuses one at or below a number it has seen. */
let lastSearchRequest = 0;

interface OntologySearchInput {
  query: string;
  /** Every node of the scope, the array a revision was made from. */
  nodes: readonly KnowledgeGraphNode[];
  /** The nodes the map draws, which the search reads. */
  drawnNodes: readonly KnowledgeGraphNode[];
  kinds: ReadonlySet<string>;
  projectIds: ReadonlySet<string>;
  limit: number;
  /** Rust's revision of the open folder; absent, or of other nodes, the WebView ranks by itself. */
  revision: OpenVaultRevision | null;
}

function pageOfReply(reply: SearchReply, nodes: readonly KnowledgeGraphNode[]): OntologySearchPage {
  return {
    results: reply.rows.flatMap((row) => {
      const node = nodes[row.node];
      if (!node) return [];
      return [{ node, score: row.score, ...(row.matched ? { matched: row.matched } : {}) }];
    }),
    total: reply.total,
    totalByKind: reply.totalByKind,
  };
}

/**
 * The palette's ranked concepts. In the app Rust ranks the open folder (`open_vault_search`) and
 * the rows of the newest current reply stay until the next one arrives; without a revision for
 * these nodes (the website, tests, a refused snapshot or a failed search) the same ranking runs
 * here.
 */
export function useOntologySearchPage({
  query,
  nodes,
  drawnNodes,
  kinds,
  projectIds,
  limit,
  revision,
}: OntologySearchInput): OntologySearchPage {
  const asksRust = revision !== null && revision.nodes === nodes;
  const [answered, setAnswered] = useState<{ revision: OpenVaultRevision; page: OntologySearchPage } | null>(null);
  const [failedRevision, setFailedRevision] = useState<OpenVaultRevision | null>(null);
  const newestRequest = useRef(0);

  useEffect(() => {
    if (!asksRust || failedRevision === revision) return;
    lastSearchRequest += 1;
    const request = lastSearchRequest;
    newestRequest.current = request;
    const { identity } = revision;
    searchOpenVault({
      stamp: { openId: identity.openId, revision: identity.revision, request },
      query,
      kinds: kinds.size > 0 ? ([...kinds] as NodeKind[]) : [...DRAWN_KINDS],
      projectIds: [...projectIds],
      limit,
    }).then(
      (reply) => {
        if (!replyIsCurrent(identity, newestRequest.current, reply.stamp)) return;
        setAnswered({ revision, page: pageOfReply(reply, revision.nodes) });
      },
      (code: unknown) => {
        // A newer keystroke or revision answers a cancelled or outdated search.
        if (code === "cancelled" || code === "stale-revision" || code === "stale-open") return;
        setFailedRevision(revision);
      },
    );
  }, [asksRust, failedRevision, revision, query, kinds, projectIds, limit]);

  const rustPage = asksRust && answered?.revision === revision ? answered.page : null;
  const ranksHere = !asksRust || failedRevision === revision || rustPage === null;
  const localPage = useMemo(
    () => (ranksHere ? matchOntologyNodes(query, drawnNodes, limit, { kinds, projectIds }) : null),
    [ranksHere, query, drawnNodes, limit, kinds, projectIds],
  );
  return rustPage && failedRevision !== revision ? rustPage : (localPage ?? EMPTY_PAGE);
}

const EMPTY_PAGE: OntologySearchPage = { results: [], total: 0, totalByKind: {} };
