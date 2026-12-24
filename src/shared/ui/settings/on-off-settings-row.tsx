import type { ComponentProps } from 'react';
import { useTranslations } from 'use-intl';

import type { OnOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SettingsRow } from './settings-rows';

/** A settings row whose whole control is a declared on or off. */
export function OnOffSettingsRow({
  settingId,
  onOff,
  ...row
}: Pick<ComponentProps<typeof SettingsRow>, 'label' | 'caption' | 'captionTone'> & { settingId: string; onOff: OnOffPreference }) {
  const t = useTranslations('nav.settingsMenu');
  return (
    <SettingsRow
      {...row}
      settingId={settingId}
      testId={`app-settings-${settingId}`}
      preference={settingPreference(onOff)}
      control={
        <SegmentedControl
          ariaLabel={row.label}
          testId={`app-settings-${settingId}-switch`}
          value={onOff.use()}
          onChange={onOff.write}
          options={[
            { value: true, label: t('toggleOn') },
            { value: false, label: t('toggleOff') },
          ]}
        />
      }
    />
  );
}
