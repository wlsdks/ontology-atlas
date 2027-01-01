import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { heldSetting } from '@/shared/lib/settings/held-setting';
import type { SettingPreference } from '@/shared/lib/settings/setting-preference';

import {
  harnessImproveAvailable,
  readHarnessImproveSettings,
  setHarnessImproveEnabled,
  setHarnessImproveRetention,
  subscribeHarnessImproveChanged,
  type HarnessImproveSettings,
} from './tauri-harness-improve';

/** A check grows the history while Settings is open. */
export const harnessSettings = heldSetting(readHarnessImproveSettings, subscribeHarnessImproveChanged);

type Kept = Pick<HarnessImproveSettings, 'enabled' | 'retention'>;

/** The settings of a new install (`harness_improve/contract.rs`). */
const DEFAULTS: Kept = { enabled: true, retention: 'd120' };
const WRITE: { [Field in keyof Kept]: (value: Kept[Field]) => Promise<void> } = {
  enabled: setHarnessImproveEnabled,
  retention: setHarnessImproveRetention,
};

/** Shows the choice at once; the read after the save shows what the app kept. Rejects where it was not saved. */
export async function keepHarnessSetting<Field extends keyof Kept>(field: Field, value: Kept[Field]): Promise<void> {
  const held = harnessSettings.read();
  if (held !== null && held !== 'failed') harnessSettings.show({ ...held.value, [field]: value });
  try {
    await WRITE[field](value);
  } finally {
    await harnessSettings.refresh();
  }
}

export function harnessPreference(field: keyof Kept): SettingPreference {
  const read = () => {
    const held = harnessSettings.read();
    return held === null || held === 'failed' ? DEFAULTS[field] : held.value[field];
  };
  return {
    isChanged: () => read() !== DEFAULTS[field],
    reset: () => void keepHarnessSetting(field, DEFAULTS[field]).catch((error: unknown) => reportWebviewError('unhandledrejection', error)),
    subscribe: (onChange) => (harnessImproveAvailable() ? harnessSettings.subscribe(onChange) : () => undefined),
    value: { read, fallback: DEFAULTS[field] },
  };
}
