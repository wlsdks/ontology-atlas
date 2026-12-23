import { useTranslations } from 'use-intl';
import { useCallback } from 'react';

import { failureCopy, type FailureLookup, type FailureReading, type FailureSource } from './failure-code';

export type { FailureCopy } from './failure-code';

/**
 * The `failures` catalogue as a lookup. Only the catalogue's own sentences count: `t.has` answers
 * true for `constructor` or `toString`, which every object inherits, and a code not yet in
 * `messages/*.json` must read as unknown instead of as a key path.
 */
export function useFailureLookup(): FailureLookup {
  const t = useTranslations('failures');
  // An inherited name resolves to a function or an object, never to a string.
  return useCallback((code: string, values = { detail: '' }) => (t.has(code) && typeof t.raw(code) === 'string' ? t(code, values) : undefined), [t]);
}

/**
 * `failureCopy` in the reader's language: the screen passes its own sentence as the fallback, and
 * `other-program` when the words are not Atlas's or the operating system's.
 */
export function useFailureSentence(): (error: unknown, fallback: string, source?: FailureSource) => FailureReading {
  const lookup = useFailureLookup();
  return useCallback((error: unknown, fallback: string, source?: FailureSource): FailureReading => failureCopy(error, fallback, lookup, source), [lookup]);
}
