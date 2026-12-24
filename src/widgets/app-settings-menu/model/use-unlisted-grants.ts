import { useCallback, useEffect, useState } from 'react';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { LocalVaultActions } from '@/entities/vault-session';

/** How many folders Atlas may still read that no row of the list shows; 0 while it cannot tell. */
export function useUnlistedGrants(listed: readonly LocalFsHandleRecord[], tellRemovals: LocalVaultActions['tellRemovals']) {
  const [count, setCount] = useState(0);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    void tellRemovals([]).then(
      (told) => {
        if (isCurrent) setCount(told === 'untold' ? 0 : told.unlisted);
      },
      () => undefined,
    );
    return () => {
      isCurrent = false;
    };
  }, [listed, tellRemovals, asked]);
  return { count, countAgain: useCallback(() => setAsked((times) => times + 1), []) };
}
