import { useCallback, useEffect, useRef, type RefObject } from 'react';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { recentVaultRowKey } from '../lib/recent-vault-row';

/**
 * Forget handlers for the missing-folder group. Once its last folder is forgotten the group
 * unmounts, so focus would fall to the page's top: it lands on the list's first folder instead.
 * The request waits until the forgotten folders have left the group. The removal lands after
 * awaited writes, and the group can change first for another reason (a late answer, a folder
 * found again): taking the request then would leave none for the removal that empties the group.
 */
export function useForgetMissing({
  listRef,
  missingKeys,
  onForget,
  onForgetAll,
}: {
  listRef: RefObject<HTMLElement | null>;
  missingKeys: readonly string[];
  onForget: (record: LocalFsHandleRecord) => void;
  onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void;
}) {
  const refocusAfter = useRef<ReadonlySet<string> | null>(null);
  const missingIdentity = missingKeys.join('\n');
  useEffect(() => {
    const pending = refocusAfter.current;
    const missing = missingIdentity === '' ? [] : missingIdentity.split('\n');
    if (pending === null || missing.some((key) => pending.has(key))) return;
    refocusAfter.current = null;
    if (missing.length > 0) return;
    const list = listRef.current;
    (list?.querySelector<HTMLElement>('[data-testid="recent-vault-open"]:not([disabled])') ?? list?.querySelector<HTMLElement>('button:not([disabled])'))?.focus({ preventScroll: true });
  }, [missingIdentity, listRef]);
  const forgetMissing = useCallback(
    (record: LocalFsHandleRecord) => {
      refocusAfter.current = new Set([recentVaultRowKey(record)]);
      onForget(record);
    },
    [onForget],
  );
  const forgetAllMissing = useCallback(
    (all: readonly LocalFsHandleRecord[]) => {
      refocusAfter.current = new Set(all.map(recentVaultRowKey));
      if (onForgetAll) onForgetAll(all);
      else for (const record of all) onForget(record);
    },
    [onForget, onForgetAll],
  );
  return { forgetMissing, forgetAllMissing };
}
