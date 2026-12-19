import { useEffect, useMemo, useState } from 'react';
import type { DocumentRef, ReadDocumentDetails, VaultDocDetail } from '@/entities/docs-vault';
import { useAskOpenFolder, useGrantedVaultFiles } from '@/entities/vault-session';
import { askInParts } from '@/shared/lib/open-vault/ask-in-parts';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { documentStoreFor, type ResolvedDocumentStore } from './document-store-for';

export type DocumentDetailAnswer = VaultDocDetail | null;
interface Shown {
  origin: object;
  paths: string;
  key: string;
  value: DocumentDetailAnswer[];
}

function sameAnswers(a: readonly DocumentDetailAnswer[], b: readonly DocumentDetailAnswer[]): boolean {
  return a.length === b.length && a.every((detail, index) => detail === b[index]);
}

function useResolvedStore(doc: DocumentRef | undefined): ResolvedDocumentStore | null {
  const local = useGrantedVaultFiles();
  return useMemo(() => (doc ? documentStoreFor(doc, local) : null), [doc, local]);
}

function stampedKey(docs: readonly DocumentRef[]): string {
  return docs.map((doc) => `${doc.mtime ?? ''}\u0000${doc.path}`).join('\n');
}

/** `undefined` until every answer is known; a save never empties a surface because the answer for the version already shown stays. */
export function useDocumentDetails(docs: readonly DocumentRef[] | null | undefined): DocumentDetailAnswer[] | undefined {
  const resolved = useResolvedStore(docs?.[0]);
  const askOpenFolder = useAskOpenFolder();
  const key = docs ? stampedKey(docs) : '';
  const paths = docs ? docs.map((doc) => doc.path).join('\n') : '';
  const [shown, setShown] = useState<Shown | null>(null);
  const origin = resolved?.origin ?? null;
  // An answer from another source, or for no documents, is forgotten so it holds nothing of that folder.
  const kept = shown && docs && shown.origin === origin ? shown : null;
  const cached = docs && resolved ? docs.map((doc) => resolved.store.peek(doc)) : undefined;
  const allCached = cached !== undefined && cached.every((detail) => detail !== undefined);
  const current = allCached ? (cached as VaultDocDetail[]) : kept?.key === key ? kept.value : undefined;
  const readNeeded = Boolean(docs && docs.length > 0 && resolved && current === undefined);
  const latestDocs = useLatestRef(docs);

  useEffect(() => {
    const asked = latestDocs.current;
    if (!asked || !resolved || !readNeeded) return undefined;
    let live = true;
    const read: ReadDocumentDetails = (unread) =>
      askInParts(
        unread.map((doc) => doc.slug),
        async (slugs) => (await askOpenFolder((at) => askValidation(at, { type: 'noteDetails', slugs }))).notes,
      );
    void resolved.store.details(asked, read).then((value) => {
      if (live) setShown({ origin: resolved.origin, paths, key, value });
    });
    return () => {
      live = false;
    };
  }, [key, paths, resolved, readNeeded, latestDocs, askOpenFolder]);

  // Whatever is shown is remembered, cache-served or read, so a rebuild that empties the cache
  // keeps it on screen until the new version arrives.
  const next = current !== undefined && origin ? { origin, paths, key, value: current } : kept;
  if (next !== shown && !(next && shown && next.key === shown.key && next.origin === shown.origin && sameAnswers(next.value, shown.value))) {
    setShown(next);
  }

  if (!docs) return undefined;
  if (!resolved) return docs.map(() => null);
  if (current !== undefined) return current;
  return kept && kept.paths === paths ? kept.value : undefined;
}

export function useDocumentDetail(doc: DocumentRef | null | undefined): DocumentDetailAnswer | undefined {
  const docs = useMemo(() => (doc ? [doc] : null), [doc]);
  return useDocumentDetails(docs)?.[0];
}
