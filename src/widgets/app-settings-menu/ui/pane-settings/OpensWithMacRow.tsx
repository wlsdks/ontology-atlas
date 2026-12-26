import { useTranslations } from 'use-intl';

import { useOpensWithMac } from '@/shared/lib/opens-with-mac/tauri-opens-with-mac';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsRow } from '../settings-primitives';

export function OpensWithMacRow() {
  const t = useTranslations('settingsScreen');
  const tMenu = useTranslations('nav.settingsMenu');
  const { state, isRefused, turn } = useOpensWithMac();
  if (state === null || state === 'not-here') return null;
  const refusal = isRefused ? 'opensWithMacRefused' : 'opensWithMacCaption';
  return (
    <SettingsRow
      settingId="opens-with-mac"
      testId="app-settings-opens-with-mac"
      label={t('opensWithMacLabel')}
      caption={t(state === 'turned-off-in-settings' ? 'opensWithMacTurnedOff' : refusal)}
      control={
        <SegmentedControl
          ariaLabel={t('opensWithMacLabel')}
          testId="app-settings-opens-with-mac-switch"
          value={state === 'on'}
          onChange={turn}
          options={[
            { value: true, label: tMenu('toggleOn') },
            { value: false, label: tMenu('toggleOff') },
          ]}
        />
      }
    />
  );
}
