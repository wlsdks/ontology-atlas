import { useCallback } from 'react';

import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';

/**
 * Why a write or read of an organization folder failed, in the reader's language, for the line under
 * the screen's own sentence: a locked file, a folder that is gone. `undefined` when no sentence is
 * known for it, so a system's English never reaches the page.
 */
export function useKnownFailure(): (error: unknown) => string | undefined {
  const read = useFailureSentence();
  return useCallback((error: unknown) => {
    const { code, sentence } = read(error, '');
    return code === null ? undefined : sentence;
  }, [read]);
}
