import { useEffect, useState } from 'react';

import { readSourceUnits, type SourceUnits } from '@/shared/lib/library/source-text-client';

/**
 * Reads one file because a person opened it: only that path, inside the folder already granted.
 * Nothing is kept past the file being open and nothing is sent.
 */
export interface SourceTextState {
  /** `reading` while the read is in flight; `failed` when the file could not be read. */
  phase: 'reading' | 'ready' | 'failed';
  text: SourceUnits | null;
  /** The failed read's rejection; `useSourceFailureReason` says it in words. */
  error: unknown;
}

const READING: SourceTextState = { phase: 'reading', text: null, error: null };
const NO_FOLDER: SourceTextState = { phase: 'failed', text: null, error: null };

export function useSourceText({ path, rootPath, mtime }: {
  path: string;
  /** The opened folder, which the source's path is inside. */
  rootPath: string | null;
  /** The file's listed time: an edit keeps the path, so this is what asks for another read. */
  mtime: number | undefined;
}): SourceTextState {
  const [answer, setAnswer] = useState<{ key: string; state: SourceTextState } | null>(null);
  // The folder too: two folders may hold the same path.
  const key = rootPath ? JSON.stringify([rootPath, path]) : null;

  useEffect(() => {
    if (!key || !rootPath) return;
    let live = true;
    readSourceUnits(rootPath, path).then(
      (text) => { if (live) setAnswer({ key, state: { phase: 'ready', text, error: null } }); },
      (error: unknown) => { if (live) setAnswer({ key, state: { phase: 'failed', text: null, error } }); },
    );
    return () => { live = false; };
  }, [key, mtime, path, rootPath]);

  if (!key) return NO_FOLDER;
  return answer?.key === key ? answer.state : READING;
}
