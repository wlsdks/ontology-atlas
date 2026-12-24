import type { LibrarySourceRow } from '@/entities/docs-vault';
import { readSourceUnits } from '@/shared/lib/library/source-text-client';

type CitationRefusal =
  | { reason: 'source' | 'changed' | 'anchor' }
  /** The cited file could not be read; `error` is the read's rejection. */
  | { reason: 'unreadable'; error: unknown };

/**
 * Whether every citation of a report names a passage its source still has, at the version listed:
 * the first refusal, `null` when all resolve, or `dropped` once `wanted` answers false. Each file is
 * read once however many citations name it, one file at a time.
 */
export async function checkReportCitations({ rootPath, citations, sources, wanted }: {
  /** The opened folder, which every citation's path is inside. */
  rootPath: string | null;
  citations: readonly { path: string; anchor: string }[];
  sources: readonly LibrarySourceRow[];
  wanted: () => boolean;
}): Promise<CitationRefusal | 'dropped' | null> {
  /** Null for a file of a kind the app takes no text from. */
  const anchorsByPath = new Map<string, Set<string> | null>();
  for (const { path, anchor } of citations) {
    const listed = sources.find((source) => source.path === path);
    if (!listed || rootPath === null) return { reason: 'source' };
    let anchors = anchorsByPath.get(path);
    if (anchors === undefined) {
      let read;
      try {
        read = await readSourceUnits(rootPath, path);
      } catch (error) {
        return wanted() ? { reason: 'unreadable', error } : 'dropped';
      }
      if (!wanted()) return 'dropped';
      if (read.mtimeMs !== listed.mtime || read.byteLength !== listed.bytes) return { reason: 'changed' };
      anchors = read.format === 'pdf' || read.format === 'binary' ? null : new Set(read.units.map((unit) => unit.anchor));
      anchorsByPath.set(path, anchors);
    }
    // The app takes no text from a PDF, so whether its page is there is the reader's to see.
    if (!anchors) continue;
    if (!anchors.has(anchor)) return { reason: 'anchor' };
  }
  return null;
}
