import { useCallback, useMemo } from "react";
import { useOntologyInsight, useOpenVaultRevisionState } from "@/features/vault-ontology";
import { useVaultSessionIdentityScope } from "@/entities/vault-session";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { askOnSnapshot } from "@/shared/lib/open-vault/ask-on-snapshot";
import { replyIsCurrent } from "@/shared/lib/open-vault/reply-is-current";
import { nextRequestNumber } from "@/shared/lib/open-vault/request-number";
import { filterOpenVaultNames, isKeptAt } from "@/shared/lib/open-vault/tauri-open-vault";
import { useHeldAnswer, type HeldAnswerState } from "@/shared/lib/open-vault/use-held-answer";

/** The concepts one query matched, by id. */
export interface ConceptMatches {
  query: string;
  ids: ReadonlySet<string>;
}

/**
 * The INDEX and realm-ledger search: Rust answers which concepts of the open folder a query matches
 * by name or id slug (`open_vault_name_filter`), and the last answer stays until the next one.
 * An empty field asks nothing; the tree is then the list without a search.
 */
export function useConceptNameFilter(query: string): HeldAnswerState<ConceptMatches> {
  const { insight } = useOntologyInsight();
  const revisionState = useOpenVaultRevisionState(insight);
  const folderScope = useVaultSessionIdentityScope();
  const trimmed = query.trim();
  const revision = revisionState.status === "acknowledged" ? revisionState.revision : null;
  const ask = useMemo(
    () =>
      revision === null || trimmed === ""
        ? null
        : async (): Promise<ConceptMatches> => {
            const { nodes } = revision;
            const reply = await askOnSnapshot(revision, async (identity) => {
              const request = nextRequestNumber("index-filter");
              const answered = await filterOpenVaultNames({ stamp: { ...identity, request }, list: "concepts", query: trimmed });
              if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure("cancelled");
              return answered;
            });
            const ids = new Set<string>();
            nodes.forEach((node, position) => {
              if (isKeptAt(reply, position)) ids.add(node.id);
            });
            return { query: trimmed, ids };
          },
    [revision, trimmed],
  );
  const resendSnapshot = revisionState.status === "refused" ? revisionState.resendSnapshot : undefined;
  const beforeAskAgain = useCallback(() => resendSnapshot?.(), [resendSnapshot]);
  return useHeldAnswer({
    input: trimmed === "" ? null : trimmed,
    scope: folderScope,
    ask,
    refusal: revisionState.status === "refused" ? revisionState.code : null,
    beforeAskAgain,
  });
}
