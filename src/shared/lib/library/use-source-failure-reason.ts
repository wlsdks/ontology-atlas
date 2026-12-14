import { useCallback } from 'react';

import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { useNativeErrorLookup } from '@/shared/lib/desktop-shell/use-native-error-lookup';

/**
 * Why a source could not be read, in the reader's language, or `null` when the failure has no
 * sentence: a file that left the folder answers only the system's English. The code's detail (byte
 * counts, a ZIP entry's name) is left out of the sentence.
 */
export function useSourceFailureReason(): (error: unknown) => string | null {
  const lookup = useNativeErrorLookup();
  return useCallback((error: unknown) => {
    const { code } = parseNativeError(error);
    return (code && lookup(code)) || null;
  }, [lookup]);
}
