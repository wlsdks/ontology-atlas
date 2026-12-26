import { useCallback, useEffect, useState } from 'react';

import type { LoginOpening } from '@/shared/contract/opens-with-mac';
import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

interface OpensWithMacSetting {
  /** `null` until macOS answered. The person can change it in System Settings too. */
  state: LoginOpening | null;
  /** Whether macOS did not take the last press. */
  isRefused: boolean;
  turn: (isOn: boolean) => void;
}

export function useOpensWithMac(): OpensWithMacSetting {
  const [state, setState] = useState<LoginOpening | null>(null);
  const [isRefused, setIsRefused] = useState(false);
  const read = useCallback(async () => {
    if (nativeInvoke() === null) return;
    const reply = await call('opens_with_mac', {});
    if (reply.kind === 'ok') setState(reply.value);
  }, []);
  const turn = useCallback((isOn: boolean) => {
    void nativeInvoke()?.<boolean>('opens_with_mac_set', { isOn }).then(async (isTaken) => {
      setIsRefused(!isTaken);
      await read();
    }).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  }, [read]);
  useEffect(() => {
    const readAgain = () => void read();
    readAgain();
    window.addEventListener('focus', readAgain);
    return () => window.removeEventListener('focus', readAgain);
  }, [read]);
  return { state, isRefused, turn };
}
