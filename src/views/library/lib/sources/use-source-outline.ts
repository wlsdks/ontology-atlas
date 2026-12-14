import { useEffect, useState } from 'react';

import { readSourceOutline, type SourceOutline } from '@/shared/lib/library/source-text-client';

/**
 * Reads one file's shape because a person opened its pane: one file, inside the granted folder,
 * nothing kept. `SourceSummary` prints `source.openedForOutline` once answered. Arriving by a
 * citation reads the file twice (here and `use-cited-passage.ts`).
 */

export interface SourceOutlineState {
  path: string;
  /** `reading` while the read is in flight; `failed` when the file could not be read. */
  phase: 'reading' | 'ready' | 'failed';
  outline: SourceOutline | null;
  /** The failed read's rejection; `useSourceFailureReason` says it in words. */
  error: unknown;
}

export function useSourceOutline({
  path,
  rootPath,
  mtime,
  enabled,
}: {
  /** The open source's path, or null when the pane is showing something else. */
  path: string | null;
  /** The opened folder, which the source's path is inside. */
  rootPath: string | null;
  /** The file's listed time: an edit keeps the path, so this is what asks for another read. */
  mtime: number | undefined;
  enabled: boolean;
}): SourceOutlineState | null {
  const [answer, setAnswer] = useState<{ key: string; state: SourceOutlineState } | null>(null);
  const wanted = enabled && path ? path : null;
  // The folder too: two folders may hold the same path.
  const key = wanted && rootPath ? JSON.stringify([rootPath, wanted]) : null;

  useEffect(() => {
    if (!key || !rootPath || !wanted) return;
    let live = true;
    readSourceOutline(rootPath, wanted).then(
      (outline) => {
        if (live) setAnswer({ key, state: { path: wanted, phase: 'ready', outline, error: null } });
      },
      (error: unknown) => {
        /*
         * A shape Atlas could not read is not a shape of zero parts. The section says it
         * could not read the file; it never prints a count it does not have.
         */
        if (live) setAnswer({ key, state: { path: wanted, phase: 'failed', outline: null, error } });
      },
    );
    return () => {
      // Closing the pane, or opening another file, drops the answer. There is no cache.
      live = false;
    };
  }, [key, mtime, rootPath, wanted]);

  if (!wanted) return null;
  if (!key) return { path: wanted, phase: 'failed', outline: null, error: null };
  /*
   * `reading` is derived, as in `use-cited-passage.ts`: while the state holds another
   * file's answer — or nothing yet — this pane is reading, and saying so needs no render
   * of its own.
   */
  if (answer?.key !== key) return { path: wanted, phase: 'reading', outline: null, error: null };
  return answer.state;
}
