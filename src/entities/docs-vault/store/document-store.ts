import { NOTES_PER_QUESTION_MAX } from '@/shared/lib/open-vault/validation-protocol';

import { createLruCache, detailCacheKey, DETAIL_CACHE_CAPACITY } from './detail-cache';
import type { DocumentRef, VaultDocDetail } from './document-detail';

/** Each document's detail, in order; `null` for a file that cannot be read. */
export type ReadDocumentDetails = (docs: readonly DocumentRef[]) => Promise<readonly (VaultDocDetail | null)[]>;

export interface DocumentStore {
  /** The cached answer, without reading or touching recency; `undefined` when not cached. */
  peek(doc: DocumentRef): VaultDocDetail | undefined;
  /** One answer per document, in order; asks only for the uncached, at most `NOTES_PER_QUESTION_MAX` per call. */
  details(docs: readonly DocumentRef[], read: ReadDocumentDetails): Promise<(VaultDocDetail | null)[]>;
}

/** O(documents asked) per call; a document already being read joins that read. */
export function createDocumentStore(capacity: number = DETAIL_CACHE_CAPACITY): DocumentStore {
  const cache = createLruCache<VaultDocDetail>(capacity);
  const inflight = new Map<string, Promise<VaultDocDetail | null>>();

  const settle = (key: string, pending: Promise<VaultDocDetail | null>) => {
    const answer = pending.then((detail) => {
      if (detail) cache.set(key, detail);
      if (inflight.get(key) === answer) inflight.delete(key);
      return detail;
    });
    inflight.set(key, answer);
  };

  const readBatch = (keys: readonly string[], docs: readonly DocumentRef[], read: ReadDocumentDetails) => {
    const answers = read(docs).catch(() => docs.map(() => null));
    keys.forEach((key, index) => settle(key, answers.then((all) => all[index] ?? null)));
  };

  const details = (docs: readonly DocumentRef[], read: ReadDocumentDetails): Promise<(VaultDocDetail | null)[]> => {
    const keys = docs.map((doc) => detailCacheKey(doc.path, doc.mtime));
    const unread: { key: string; doc: DocumentRef }[] = [];
    const queued = new Set<string>();
    keys.forEach((key, index) => {
      if (cache.peek(key) !== undefined || inflight.has(key) || queued.has(key)) return;
      queued.add(key);
      unread.push({ key, doc: docs[index] });
    });
    for (let start = 0; start < unread.length; start += NOTES_PER_QUESTION_MAX) {
      const batch = unread.slice(start, start + NOTES_PER_QUESTION_MAX);
      readBatch(batch.map((item) => item.key), batch.map((item) => item.doc), read);
    }
    return Promise.all(keys.map((key) => {
      const cached = cache.get(key);
      return cached !== undefined ? cached : (inflight.get(key) ?? Promise.resolve(null));
    }));
  };

  return { peek: (doc) => cache.peek(detailCacheKey(doc.path, doc.mtime)), details };
}
