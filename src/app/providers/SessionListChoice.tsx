import { useEffect } from 'react';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { useSessionListReadEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { setAgentSessionsRead } from '@/shared/lib/work-status/tauri-work-status';

/**
 * Tells Rust on every screen whether the person leaves the read of the session list on, since the
 * menu bar asks for that list with no screen open and Rust asks for nothing before it hears "on".
 * Renders nothing.
 */
export function SessionListChoice() {
  const isOn = useSessionListReadEnabled();
  useEffect(() => {
    setAgentSessionsRead(isOn).catch((error: unknown) => reportWebviewError('error', error, 'session list choice'));
  }, [isOn]);
  return null;
}
