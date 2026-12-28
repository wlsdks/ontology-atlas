import { useTranslations } from 'use-intl';

import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';

import { SegmentSwitch, SettingsRow } from '../settings-primitives';

export function PlanUseRow() {
  const t = useTranslations('settingsScreen');
  const tMenu = useTranslations('nav.settingsMenu');
  return (
    <SettingsRow
      settingId="plan-use"
      label={t('planUseLabel')}
      caption={t('planUseCaption')}
      control={
        <SegmentSwitch
          ariaLabel={t('planUseLabel')}
          testId="app-settings-plan-use"
          value={planUsePreference.use()}
          onChange={planUsePreference.write}
          options={[
            { value: true, label: tMenu('toggleOn') },
            { value: false, label: tMenu('toggleOff') },
          ]}
        />
      }
    />
  );
}
