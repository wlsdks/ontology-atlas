import { useCallback, useEffect, useState } from 'react';

import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { announceAgentReady, onAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';

/** Only a pass that asked for the sign-in calls an agent ready. */
function tellReady(runtimes: readonly AcpRuntimeStatus[]): void {
  for (const { id, state } of runtimes) if (state === 'ready') announceAgentReady(id);
}

/**
 * The agents this computer can run, read by the existing detection: a disk-only pass draws at once
 * and the sign-in probe corrects it. The last list survives a route change, so a return arrival
 * does not flash the searching state; both passes still run on every mount. `enabled` false (the
 * Models tab) asks nothing, since no row is drawn to use the answer.
 */
export function useAgentRuntimes(enabled: boolean): {
  runtimes: AcpRuntimeStatus[] | null;
  loginChecked: boolean;
  checking: boolean;
  findAgain: () => void;
} {
  const [runtimes, setRuntimes] = useArrivalMemory<AcpRuntimeStatus[] | null>('acp-runtimes', null);
  const [checking, setChecking] = useState(false);
  /* The first pass skips the sign-in probe, so `login-unknown` then means "not asked yet". */
  const [loginChecked, setLoginChecked] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void detectAcpRuntimes().then((fast) => {
      if (cancelled) return;
      setRuntimes(fast);
      void detectAcpRuntimes({ probeLogin: true }).then((full) => {
        if (cancelled || !full) return;
        setRuntimes(full);
        setLoginChecked(true);
        tellReady(full);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, setRuntimes]);

  const findAgain = useCallback(() => {
    setChecking(true);
    void detectAcpRuntimes({ probeLogin: true, force: true })
      .then((full) => {
        setRuntimes(full);
        setLoginChecked(true);
        if (full) tellReady(full);
      })
      .finally(() => setChecking(false));
  }, [setRuntimes]);

  // An agent installed, signed in or removed on this page changes the list beside it.
  useEffect(() => (enabled ? onAcpRuntimesChanged(findAgain) : undefined), [enabled, findAgain]);

  return { runtimes, loginChecked, checking, findAgain };
}
