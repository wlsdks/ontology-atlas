import { useTranslations } from 'use-intl';
import { useCallback } from 'react';

import { failureCopy, type FailureLookup, type FailureReading } from './failure-code';

export type { FailureCopy } from './failure-code';

/**
 * The `failures` catalogue as a lookup. `t.has`, so a code not yet in `messages/*.json` reads as
 * unknown instead of throwing on a missing key.
 */
export function useFailureLookup(): FailureLookup {
  const t = useTranslations('failures');
  return useCallback((code: string) => (t.has(code) ? t(code) : undefined), [t]);
}

/** `failureCopy` in the reader's language: the screen passes its own sentence as the fallback. */
export function useFailureSentence(): (error: unknown, fallback: string) => FailureReading {
  const lookup = useFailureLookup();
  return useCallback((error: unknown, fallback: string): FailureReading => failureCopy(error, fallback, lookup), [lookup]);
}
