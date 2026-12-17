import { useCallback, useMemo } from 'react';
import type { VaultDoc } from '@/entities/docs-vault';
import { useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useOntologyInsight, useOpenVaultRevisionState, type OpenVaultRevision } from '@/features/vault-ontology';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { askOnSnapshot } from '@/shared/lib/open-vault/ask-on-snapshot';
import { DOCUMENT_BODIES_MAX, type DocumentBodiesRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { replyIsCurrent } from '@/shared/lib/open-vault/reply-is-current';
import { nextRequestNumber } from '@/shared/lib/open-vault/request-number';
import { rankOpenVaultDocuments } from '@/shared/lib/open-vault/tauri-open-vault';
import { useHeldAnswer, type HeldAnswer } from '@/shared/lib/open-vault/use-held-answer';
import { documentBodiesOf, documentMatchesOf, keptDocumentsOf, type DocumentMatch } from './document-rows';
import type { TextSearchHits } from './use-vault-text-search';

/** As many rows as the palette lists. */
export const DOCUMENT_ROWS = 15;

interface AnsweredRows {
  query: string;
  matches: DocumentMatch[];
}

async function askRows(
  revision: OpenVaultRevision,
  query: string,
  kept: string | undefined,
  bodies: DocumentBodiesRequest | null,
): Promise<AnsweredRows> {
  const reply = await askOnSnapshot(revision, async (identity) => {
    const request = nextRequestNumber(bodies ? 'document-bodies' : 'documents');
    const answered = await rankOpenVaultDocuments({
      stamp: { ...identity, request },
      query,
      limit: DOCUMENT_ROWS,
      ...(kept === undefined ? {} : { kept }),
      ...(bodies ? { bodies } : {}),
    });
    if (!replyIsCurrent(identity, request, answered.stamp)) throw codedFailure('cancelled');
    return answered;
  });
  return { query, matches: documentMatchesOf(reply.rows, revision.documents) };
}

const answeredFor = (held: HeldAnswer<AnsweredRows> | null, query: string | null) =>
  held?.status === 'answered' && (query === null || held.value.query === query) ? held.value.matches : null;

const NO_MATCHES: DocumentMatch[] = [];

/**
 * The documents palette's rows for `query` among `listed`, ranked by Rust over the open folder's
 * snapshot. Names answer first; once the folder's index has found files, Rust reads them and ranks
 * again with their text, which the page never holds. Each kind cancels only its own older request,
 * and the last rows stay until the current query is answered.
 */
export function useDocumentRows({
  query,
  listed,
  textHits,
}: {
  query: string;
  listed: readonly VaultDoc[];
  textHits: TextSearchHits | undefined;
}): DocumentMatch[] {
  const { insight } = useOntologyInsight();
  const revisionState = useOpenVaultRevisionState(insight);
  const folderScope = useVaultSessionIdentityScope();
  const revision = revisionState.status === 'acknowledged' ? revisionState.revision : null;
  const kept = useMemo(() => (revision ? keptDocumentsOf(revision.documents, listed) : undefined), [revision, listed]);
  const bodies = useMemo(
    () => (revision && textHits ? documentBodiesOf(revision.documents, textHits.rootPath, textHits.paths, DOCUMENT_BODIES_MAX) : null),
    [revision, textHits],
  );
  const asked = query === '' ? null : query;
  const resendSnapshot = revisionState.status === 'refused' ? revisionState.resendSnapshot : undefined;
  const beforeAskAgain = useCallback(() => resendSnapshot?.(), [resendSnapshot]);
  const refusal = revisionState.status === 'refused' ? revisionState.code : null;

  const askNames = useMemo(() => (revision === null ? null : () => askRows(revision, query, kept, null)), [revision, query, kept]);
  const names = useHeldAnswer({ input: asked, scope: folderScope, ask: askNames, refusal, beforeAskAgain });

  const askBodies = useMemo(
    () => (revision === null || bodies === null ? null : () => askRows(revision, query, kept, bodies)),
    [revision, query, kept, bodies],
  );
  const bodiesInput = asked === null || bodies === null ? null : JSON.stringify([query, bodies.documents]);
  const withBodies = useHeldAnswer({ input: bodiesInput, scope: folderScope, ask: askBodies, refusal, beforeAskAgain });

  return (
    answeredFor(withBodies.held, query) ??
    answeredFor(names.held, query) ??
    answeredFor(withBodies.held, null) ??
    answeredFor(names.held, null) ??
    NO_MATCHES
  );
}
