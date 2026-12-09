import { useCallback, useEffect, useRef, type RefObject } from 'react';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/**
 * Forget handlers for the missing-folder group. Once its last folder is forgotten the group
 * unmounts, so focus would fall to the page's top: it lands on the list's first folder instead.
 */
export function useForgetMissing({
  listRef,
  missingCount,
  onForget,
  onForgetAll,
}: {
  listRef: RefObject<HTMLElement | null>;
  missingCount: number;
  onForget: (record: LocalFsHandleRecord) => void;
  onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void;
}) {
  const refocusAfterForget = useRef(false);
  useEffect(() => {
    if (!refocusAfterForget.current) return;
    refocusAfterForget.current = false;
    if (missingCount > 0) return;
    const list = listRef.current;
    (list?.querySelector<HTMLElement>('[data-testid="recent-vault-open"]:not([disabled])') ?? list?.querySelector<HTMLElement>('button:not([disabled])'))?.focus({ preventScroll: true });
  }, [missingCount, listRef]);
  const forgetMissing = useCallback(
    (record: LocalFsHandleRecord) => {
      refocusAfterForget.current = true;
      onForget(record);
    },
    [onForget],
  );
  const forgetAllMissing = useCallback(
    (all: readonly LocalFsHandleRecord[]) => {
      refocusAfterForget.current = true;
      if (onForgetAll) onForgetAll(all);
      else for (const record of all) onForget(record);
    },
    [onForget, onForgetAll],
  );
  return { forgetMissing, forgetAllMissing };
}
