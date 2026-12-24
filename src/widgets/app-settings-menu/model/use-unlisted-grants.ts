import { useCallback, useEffect, useState } from 'react';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { LocalVaultActions } from '@/entities/vault-session';

/** What clearing the list would still take with no row left. */
interface Unlisted {
  /** Folders Atlas may read that no row shows. */
  readonly grants: number | 'untold';
  /** Whether undo history an earlier clearing was to delete is still there. */
  readonly undoLeft: boolean;
}

const NOTHING: Unlisted = { grants: 0, undoLeft: false };
const UNTOLD: Unlisted = { grants: 'untold', undoLeft: false };

export function useUnlistedGrants(listed: readonly LocalFsHandleRecord[], tellRemovals: LocalVaultActions['tellRemovals']) {
  const [unlisted, setUnlisted] = useState(NOTHING);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    void tellRemovals([]).then(
      (told) => (told === 'untold' ? UNTOLD : { grants: told.unlisted ?? ('untold' as const), undoLeft: told.undoLeft }),
      () => UNTOLD,
    ).then((answer) => {
      if (isCurrent) setUnlisted(answer);
    });
    return () => {
      isCurrent = false;
    };
  }, [listed, tellRemovals, asked]);
  return { ...unlisted, isAny: unlisted.grants !== 0 || unlisted.undoLeft, askAgain: useCallback(() => setAsked((times) => times + 1), []) };
}
