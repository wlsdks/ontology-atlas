import { useTranslations } from 'use-intl';
import { indexCollapsedPreference } from '@/shared/lib/preferences/index-panel-preference';
import { walkedPathPreference } from '@/shared/lib/preferences/walked-path-preference';
import { MapSpeedSettings } from '../pane-settings/MapSpeedSettings';
import { MapViewSettings } from '../pane-settings/MapViewSettings';
import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

export function MapPane({ onClose }: { onClose: (returnFocus: boolean) => void }) {
  const t = useTranslations('nav.settingsMenu');
  const gathered = useTranslations('settingsGathered');
  const indexCollapsed = indexCollapsedPreference.use();
  const walkedPath = walkedPathPreference.use();
  return (
    <div className="grid min-w-0 gap-6">
    <MapViewSettings onClose={onClose} />
    <SettingsGroup label={t('mapGroups.canvas')} testId="app-settings-map-group">
      <MapSpeedSettings />
      <SettingsRow
        settingId="index-default"
        testId="app-settings-index-default-row"
        label={t('indexDefaultLabel')}
        control={
          <SegmentSwitch
            ariaLabel={t('indexDefaultLabel')}
            testId="app-settings-index-default"
            value={indexCollapsed}
            onChange={indexCollapsedPreference.write}
            options={[
              { value: false, label: t('indexDefaultExpanded') },
              { value: true, label: t('indexDefaultCollapsed') },
            ]}
          />
        }
      />
      <SettingsRow
        settingId="walked-path"
        testId="app-settings-walked-path"
        label={t('walkedPathLabel')}
        caption={t('walkedPathCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('walkedPathLabel')}
            testId="app-settings-walked-path-switch"
            value={walkedPath}
            onChange={walkedPathPreference.write}
            options={[
              { value: true, label: gathered('on') },
              { value: false, label: gathered('off') },
            ]}
          />
        }
      />
    </SettingsGroup>
    </div>
  );
}
