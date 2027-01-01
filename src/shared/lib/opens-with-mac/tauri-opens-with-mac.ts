import { useState, useSyncExternalStore } from 'react';

import type { LoginOpening } from '@/shared/contract/opens-with-mac';
import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { heldSetting } from '@/shared/lib/settings/held-setting';
import type { SettingPreference } from '@/shared/lib/settings/setting-preference';

/** The person can change it in System Settings too, so it is asked again as the window is come back to. */
const opening = heldSetting<LoginOpening | null>(
  async () => {
    if (nativeInvoke() === null) return null;
    const reply = await call('opens_with_mac', {});
    return reply.kind === 'ok' ? reply.value : stateNow();
  },
  (onMoved) => {
    window.addEventListener('focus', onMoved);
    return () => window.removeEventListener('focus', onMoved);
  },
);

function stateNow(): LoginOpening | null {
  const held = opening.read();
  return held === null || held === 'failed' ? null : held.value;
}

/** Whether macOS took it. */
async function turn(isOn: boolean): Promise<boolean> {
  const isTaken = await nativeInvoke()?.<boolean>('opens_with_mac_set', { isOn });
  await opening.refresh();
  return isTaken !== false;
}

const reportRefusal = (error: unknown) => reportWebviewError('unhandledrejection', error);

interface OpensWithMacSetting {
  /** `null` until macOS answered. */
  state: LoginOpening | null;
  /** Whether macOS did not take the last press. */
  isRefused: boolean;
  turn: (isOn: boolean) => void;
}

export function useOpensWithMac(): OpensWithMacSetting {
  const state = useSyncExternalStore(opening.subscribe, stateNow, () => null);
  const [isRefused, setIsRefused] = useState(false);
  return { state, isRefused, turn: (isOn) => void turn(isOn).then((isTaken) => setIsRefused(!isTaken), reportRefusal) };
}

export const opensWithMacPreference: SettingPreference = {
  isChanged: () => stateNow() === 'on',
  reset: () => void turn(false).catch(reportRefusal),
  subscribe: opening.subscribe,
  value: { read: () => stateNow() === 'on', fallback: false },
};
