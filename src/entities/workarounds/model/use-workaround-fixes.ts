import { isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';

import { listWorkaroundFixes, type FixRecord } from '@/shared/lib/workarounds';

const NO_FIXES: readonly FixRecord[] = [];

/**
 * The fixes Atlas started in the repository that holds `vaultRoot`, as Git lists them
 * (`fix_worktree.rs`): read when `active` turns on and again on `reload`, after a fix starts,
 * is judged, discarded or removed. A failed read keeps the last list.
 */
export function useWorkaroundFixes(vaultRoot: string | null, active: boolean): { fixes: readonly FixRecord[]; reload: () => void } {
  const usable = active && vaultRoot !== null && isTauri();
  const [held, setHeld] = useState<{ root: string; fixes: readonly FixRecord[] } | null>(null);
  const [round, setRound] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    if (!usable || vaultRoot === null) return undefined;
    const read = ++latest.current;
    listWorkaroundFixes(vaultRoot).then(
      (fixes) => {
        if (read === latest.current) setHeld({ root: vaultRoot, fixes });
      },
      () => undefined,
    );
    return () => {
      latest.current += 1;
    };
  }, [usable, vaultRoot, round]);

  const reload = useCallback(() => setRound((value) => value + 1), []);
  return { fixes: held && held.root === vaultRoot ? held.fixes : NO_FIXES, reload };
}
