import { useEffect } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { setPlanUseRead } from '@/shared/lib/menu-bar/tauri-plan-use';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';
import { useLoadReadEnabled, useSessionListReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { setAgentSessionsRead, setLoadAllowed } from '@/shared/lib/work-status/tauri-work-status';

/**
 * Tells Rust on every screen whether the person leaves the read of the session list, that of load and that
 * of the agents' plans on, since the menu bar reads them with no screen open and Rust reads nothing before
 * it hears "on".
 * Renders nothing.
 */
export function MenuBarChoices() {
  const isListOn = useSessionListReadEnabled();
  const isLoadOn = useLoadReadEnabled();
  const isPlanUseOn = planUsePreference.use();
  useEffect(() => {
    setAgentSessionsRead(isListOn).catch((error: unknown) => reportWebviewError('error', error, 'session list choice'));
  }, [isListOn]);
  useEffect(() => {
    setLoadAllowed(isLoadOn).catch((error: unknown) => reportWebviewError('error', error, 'load choice'));
  }, [isLoadOn]);
  useEffect(() => {
    setPlanUseRead(isPlanUseOn).catch((error: unknown) => reportWebviewError('error', error, 'plan use choice'));
  }, [isPlanUseOn]);
  return null;
}
