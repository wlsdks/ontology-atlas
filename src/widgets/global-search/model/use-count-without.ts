import { useEffect, useState } from "react";
import { isGraphDrawnKind } from "@/entities/knowledge-graph";
import type { OpenVaultRevisionState } from "@/features/vault-ontology";
import { NODE_KINDS, type GitLook, type SearchFilters } from "@/shared/lib/open-vault/open-vault-protocol";
import { askOnSnapshot } from "@/shared/lib/open-vault/ask-on-snapshot";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { searchOpenVault } from "@/shared/lib/open-vault/tauri-open-vault";

const DRAWN_KINDS = NODE_KINDS.filter((kind) => isGraphDrawnKind(kind));

/**
 * When the filters leave nothing: how many rows the query leaves with `filters`, the active ones
 * less the value the empty line offers to remove. Rust counts it (`open_vault_search`, limit 0);
 * `null` until it answers or while nothing is asked.
 */
export function useCountWithout({
  revisionState,
  query,
  filters,
  git,
}: {
  revisionState: OpenVaultRevisionState;
  query: string;
  /** `null` asks nothing. */
  filters: SearchFilters | null;
  git: GitLook;
}): { key: string; count: number } | null {
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const key = filters === null ? null : JSON.stringify([query, filters]);
  const [counted, setCounted] = useState<{ key: string; count: number } | null>(null);
  useEffect(() => {
    if (revision === null || filters === null || key === null) return undefined;
    let current = true;
    void askOnSnapshot(revision, (identity) =>
      searchOpenVault({
        stamp: { ...identity, request: nextRequestNumber("search") },
        query,
        kinds: [...DRAWN_KINDS],
        projectIds: [],
        limit: 0,
        filters,
        git,
      }),
    ).then(
      (reply) => {
        if (current) setCounted({ key, count: reply.total });
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked by its key.
  }, [revision, key]);
  return counted !== null && counted.key === key ? counted : null;
}
