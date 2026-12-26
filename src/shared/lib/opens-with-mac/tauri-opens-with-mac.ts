import { useCallback, useEffect, useState } from 'react';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** How macOS has it, which the person can change in System Settings too (`src-tauri/src/app_shell/opens_with_mac.rs`). */
export type OpensWithMac = 'on' | 'off' | 'turnedOffInSettings' | 'notHere';

/** `null` until macOS answered. */
export function useOpensWithMac(): readonly [OpensWithMac | null, (isOn: boolean) => void] {
  const [state, setState] = useState<OpensWithMac | null>(null);
  const ask = useCallback((command: string, args?: { isOn: boolean }) => {
    void nativeInvoke()?.<OpensWithMac>(command, args).then(setState, (error: unknown) => reportWebviewError('unhandledrejection', error));
  }, []);
  useEffect(() => {
    const read = () => ask('opens_with_mac');
    read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [ask]);
  return [state, useCallback((isOn: boolean) => ask('opens_with_mac_set', { isOn }), [ask])];
}
