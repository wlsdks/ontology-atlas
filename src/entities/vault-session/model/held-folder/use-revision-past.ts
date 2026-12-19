import { useCallback, useEffect, useRef } from 'react';

import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { deadline } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/**
 * Resolves `true` once the page holds a revision other than `at`, `false` if `ms` pass first. A
 * question refused because a save moved the folder waits on it, then is asked again.
 */
export type RevisionPast = (at: OpenVaultIdentity, ms: number) => Promise<boolean>;

/**
 * Waits on the commits that bring the page's held revision (`identity`, as this component renders
 * it), instead of looking again on a timer.
 */
export function useRevisionPast(identity: OpenVaultIdentity | null): RevisionPast {
  const latest = useLatestRef(identity);
  const waiting = useRef(new Set<() => void>());
  useEffect(() => {
    const told = [...waiting.current];
    waiting.current.clear();
    for (const tell of told) tell();
  }, [identity]);
  return useCallback((at, ms) => {
    if (latest.current !== at) return Promise.resolve(true);
    if (ms <= 0) return Promise.resolve(false);
    return new Promise((resolve) => {
      const tell = () => {
        if (latest.current === at) {
          waiting.current.add(tell);
          return;
        }
        stop();
        resolve(true);
      };
      const stop = deadline(() => {
        waiting.current.delete(tell);
        resolve(false);
      }, ms);
      waiting.current.add(tell);
    });
  }, [latest]);
}
