import { useCallback, useEffect, useState } from 'react';

import {
  allowNotifications,
  readAttentionReadiness,
  requestWindowAttention,
  sendNotification,
  type AttentionReadiness,
} from './attention-bridge';
import type { AttentionNoticeCopy } from './use-agent-attention';

/** `pending` until the app answers; `absent` in a browser or when the app cannot say. */
export type AttentionReadinessState =
  | { kind: 'pending' }
  | { kind: 'absent' }
  | { kind: 'ready'; readiness: AttentionReadiness };

export type AttentionTestResult = 'sent' | 'blocked' | 'nothing' | 'unavailable';

/**
 * Sends the test by the deliveries the person keeps on. Asking the system's permission happens
 * here, on the press, and never before.
 */
export async function sendAttentionTest(
  delivery: { systemNotification: boolean; dock: boolean },
  copy: AttentionNoticeCopy,
): Promise<AttentionTestResult> {
  if (!delivery.systemNotification && !delivery.dock) return 'nothing';
  const readiness = await readAttentionReadiness();
  if (!readiness) return 'unavailable';
  let reached = false;
  if (delivery.systemNotification) {
    const permission = readiness.notifications === 'granted' ? 'granted' : await allowNotifications();
    if (permission !== 'granted') return 'blocked';
    if (!(await sendNotification(copy.title, copy.body))) return 'blocked';
    reached = true;
  }
  if (delivery.dock) reached = (await requestWindowAttention(false)) || reached;
  return reached ? 'sent' : 'blocked';
}

export function useAttentionReadiness(): {
  state: AttentionReadinessState;
  /** Asks the system on the person's press and reads the answer back. */
  allow: () => Promise<void>;
  refresh: () => Promise<void>;
} {
  const [state, setState] = useState<AttentionReadinessState>({ kind: 'pending' });
  const refresh = useCallback(async () => {
    const readiness = await readAttentionReadiness();
    setState(readiness ? { kind: 'ready', readiness } : { kind: 'absent' });
  }, []);
  const allow = useCallback(async () => {
    await allowNotifications();
    await refresh();
  }, [refresh]);
  useEffect(() => {
    let live = true;
    void readAttentionReadiness().then((readiness) => {
      if (live) setState(readiness ? { kind: 'ready', readiness } : { kind: 'absent' });
    });
    return () => {
      live = false;
    };
  }, []);
  return { state, allow, refresh };
}
