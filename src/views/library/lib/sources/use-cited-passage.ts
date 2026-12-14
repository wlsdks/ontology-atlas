import { useEffect, useState } from 'react';

import { readSourcePassage, type SourcePassage } from '@/shared/lib/library/source-text-client';

/**
 * Reads one file because a person pressed the citation that names it: only that path, inside the
 * folder already granted, nothing kept (dropped when the citation changes or the pane closes),
 * nothing sent.
 */

export interface CitedPassageState {
  path: string;
  anchor: string;
  /** `reading` while the read is in flight; `failed` when the file could not be read. */
  phase: 'reading' | 'ready' | 'failed';
  passage: SourcePassage | null;
  /** The failed read's rejection; `useSourceFailureReason` says it in words. */
  error: unknown;
  /** sha256 of exactly the bytes the passage came from. */
  hash: string | null;
}

export function useCitedPassage({
  citation,
  rootPath,
  mtime,
  enabled,
}: {
  /** The citation the person pressed, or null when they arrived at the file another way. */
  citation: { path: string; anchor?: string } | null;
  /** The opened folder, which the citation's path is inside. */
  rootPath: string | null;
  /** The file's listed time: an edit keeps the path, so this is what asks for another read. */
  mtime?: number;
  enabled: boolean;
}): CitedPassageState | null {
  const [answer, setAnswer] = useState<{ key: string; state: CitedPassageState } | null>(null);
  const path = citation?.path ?? null;
  const anchor = citation?.anchor ?? null;
  const wanted = enabled && path && anchor;
  // The folder too: two folders may hold the same path.
  const key = wanted && rootPath ? JSON.stringify([rootPath, path, anchor]) : null;

  useEffect(() => {
    if (!key || !rootPath || !path || !anchor) return;
    let live = true;
    readSourcePassage(rootPath, path, anchor).then(
      (passage) => {
        if (!live) return;
        setAnswer({ key, state: { path, anchor, phase: 'ready', passage, error: null, hash: passage.sha256 } });
      },
      (error: unknown) => {
        if (!live) return;
        setAnswer({ key, state: { path, anchor, phase: 'failed', passage: null, error, hash: null } });
      },
    );
    return () => {
      // Closing the pane, or pressing a different citation, discards the text. There is
      // no cache to invalidate because there is no cache.
      live = false;
    };
  }, [anchor, key, mtime, path, rootPath]);

  if (!wanted) return null;
  if (!key) return { path, anchor, phase: 'failed', passage: null, error: null, hash: null };
  /*
   * `reading` is derived rather than stored. The state this hook keeps is only ever the
   * answer for one citation; while it holds someone else's — or nothing yet — the pane
   * is reading, and saying so needs no render of its own.
   */
  if (answer?.key !== key) return { path, anchor, phase: 'reading', passage: null, error: null, hash: null };
  return answer.state;
}
