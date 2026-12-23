import { useTranslations } from 'use-intl';
import { CanvasBackgroundPicker } from '../pane-settings/appearance-pickers';
import { ExpandSettings } from '../pane-settings/ExpandSettings';
import { FootprintSettings } from '../pane-settings/FootprintSettings';
import { MapSpeedSettings } from '../pane-settings/MapSpeedSettings';
import { MapViewSettings } from '../pane-settings/MapViewSettings';
import { SegmentSwitch, SettingsGroup, SettingsGroupHeading, SettingsRow } from '../settings-primitives';

export interface MapPaneScreenControls {
  indexCollapsed: boolean;
  onIndexCollapsedChange: (collapsed: boolean) => void;
}

export function MapPane({ screenControls, onClose }: { screenControls?: MapPaneScreenControls; onClose: (returnFocus: boolean) => void }) {
  const t = useTranslations('nav.settingsMenu');
  return (
    <div className="grid min-w-0 gap-6">
    <MapViewSettings onClose={onClose} />
    <SettingsGroup label={t('mapGroups.canvas')} testId="app-settings-map-group">
      <CanvasBackgroundPicker settingId="canvas-background" />
      <MapSpeedSettings />
      {screenControls ? (
        <SettingsRow
          settingId="index-default"
          testId="app-settings-index-default-row"
          label={t('indexDefaultLabel')}
          control={
            <SegmentSwitch
              ariaLabel={t('indexDefaultLabel')}
              testId="app-settings-index-default"
              value={screenControls.indexCollapsed}
              onChange={screenControls.onIndexCollapsedChange}
              options={[
                { value: false, label: t('indexDefaultExpanded') },
                { value: true, label: t('indexDefaultCollapsed') },
              ]}
            />
          }
        />
      ) : null}
    </SettingsGroup>
    <section aria-label={t('mapGroups.expand')} className="grid min-w-0 gap-2">
      <SettingsGroupHeading label={t('mapGroups.expand')} />
      <ExpandSettings />
    </section>
    <section aria-label={t('mapGroups.footprint')} className="grid min-w-0 gap-2">
      <SettingsGroupHeading label={t('mapGroups.footprint')} />
      <p className="text-body text-[color:var(--color-text-tertiary)]">{t('mapGroups.footprintCaption')}</p>
      <FootprintSettings />
    </section>
    </div>
  );
}
