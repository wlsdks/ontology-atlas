import type { VaultDoc } from '@/entities/docs-vault';
import type { DocumentBodiesRequest, RankedDocumentRow } from '@/shared/lib/open-vault/open-vault-protocol';

/** A marked range in UTF-16 offsets, as `<Highlight>` slices it. */
export interface DocumentHit {
  start: number;
  end: number;
}

/** One row of the documents palette, as Rust ranked it (`open_vault_rank_documents`). */
export interface DocumentMatch {
  doc: VaultDoc;
  score: number;
  /** The first word in the title; `null` when the title did not match. */
  titleHit: DocumentHit | null;
  /** The line around the first match in the document's text, for a document the index found. */
  bodyHit: { text: string; hit: DocumentHit } | null;
}

/** Rust's rows as the palette draws them: each document taken from the snapshot it was asked on. */
export function documentMatchesOf(rows: readonly RankedDocumentRow[], documents: readonly VaultDoc[]): DocumentMatch[] {
  return rows.flatMap((row) => {
    const doc = documents[row.document];
    if (!doc) return [];
    return [
      {
        doc,
        score: row.score,
        titleHit: row.title ?? null,
        bodyHit: row.body ? { text: row.body.text, hit: row.body.mark } : null,
      },
    ];
  });
}

/**
 * The documents the palette lists among the snapshot's, one bit per snapshot document, lowest bit
 * first, as base64; `undefined` when it lists them all, which sends nothing. O(n) in the snapshot's
 * documents.
 */
export function keptDocumentsOf(documents: readonly VaultDoc[], listed: readonly VaultDoc[]): string | undefined {
  if (listed === documents) return undefined;
  const listedPaths = new Set(listed.map((doc) => doc.path));
  const bits = new Uint8Array(Math.ceil(documents.length / 8));
  let keptCount = 0;
  documents.forEach((doc, position) => {
    if (!listedPaths.has(doc.path)) return;
    bits[position >> 3]! |= 1 << (position & 7);
    keptCount += 1;
  });
  if (keptCount === documents.length) return undefined;
  let text = '';
  for (const byte of bits) text += String.fromCharCode(byte);
  return btoa(text);
}

/**
 * The bodies to read for the files the folder's index found: their positions in the snapshot, at
 * most `limit`. A path the snapshot does not list is left out, so Rust is never asked for it.
 */
export function documentBodiesOf(
  documents: readonly VaultDoc[],
  rootPath: string,
  hitPaths: readonly string[],
  limit: number,
): DocumentBodiesRequest | null {
  const positionByPath = new Map(documents.map((doc, position) => [doc.path, position]));
  const positions = hitPaths.flatMap((path) => positionByPath.get(path) ?? []).slice(0, limit);
  return positions.length > 0 ? { rootPath, documents: positions } : null;
}
