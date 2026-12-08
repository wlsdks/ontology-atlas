import { useTranslations } from 'use-intl';
import { useFrameMeter, writeFrameMeter } from '@/shared/lib/preferences/canvas-appearance-preferences';
import { useGuideAutoStart, writeGuideAutoStart } from '@/shared/lib/preferences/guide-auto-start';
import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';
import { DiagnosticsRow, LogsRow } from './AboutPane';

/** What a person reaches for to report a problem or measure the map, kept off the everyday panes. */
export function AdvancedPane() {
  const t = useTranslations('nav.settingsMenu');
  const screen = useTranslations('settingsScreen');
  const about = useTranslations('settingsAbout');
  const frameMeter = useFrameMeter();
  const guideAutoStart = useGuideAutoStart();
  return (
    <div className="grid min-w-0 gap-4" data-testid="app-settings-advanced">
      <SettingsGroup label={t('advancedGroups.display')}>
        <SettingsRow
          settingId="frame-meter"
          testId="app-settings-frame-meter"
          label={t('frameMeterLabel')}
          caption={t('frameMeterCaption')}
          control={
            <SegmentSwitch
              ariaLabel={t('frameMeterLabel')}
              testId="app-settings-frame-meter-switch"
              value={frameMeter}
              onChange={writeFrameMeter}
              options={[
                { value: true, label: t('frameMeterOn') },
                { value: false, label: t('frameMeterOff') },
              ]}
            />
          }
        />
        <SettingsRow
          settingId="screen-guides"
          testId="app-settings-guide-auto-start"
          label={screen('guidesLabel')}
          caption={screen('guidesCaption')}
          control={
            <SegmentSwitch
              ariaLabel={screen('guidesAutoLabel')}
              testId="app-settings-guide-auto-start-switch"
              value={guideAutoStart}
              onChange={writeGuideAutoStart}
              options={[
                { value: true, label: screen('guidesOn') },
                { value: false, label: screen('guidesOff') },
              ]}
            />
          }
        />
      </SettingsGroup>
      <SettingsGroup label={about('groups.trouble')}>
        <DiagnosticsRow />
        <LogsRow />
      </SettingsGroup>
    </div>
  );
}
