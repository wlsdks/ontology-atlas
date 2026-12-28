import { useEffect } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useLoadReadEnabled, useSessionListReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { setAgentSessionsRead, setLoadAllowed } from '@/shared/lib/work-status/tauri-work-status';

/**
 * Tells Rust on every screen whether the person leaves the read of the session list and that of load
 * on, since the menu bar reads both with no screen open and Rust reads nothing before it hears "on".
 * Renders nothing.
 */
export function MenuBarChoices() {
  const isListOn = useSessionListReadEnabled();
  const isLoadOn = useLoadReadEnabled();
  useEffect(() => {
    setAgentSessionsRead(isListOn).catch((error: unknown) => reportWebviewError('error', error, 'session list choice'));
  }, [isListOn]);
  useEffect(() => {
    setLoadAllowed(isLoadOn).catch((error: unknown) => reportWebviewError('error', error, 'load choice'));
  }, [isLoadOn]);
  return null;
}
