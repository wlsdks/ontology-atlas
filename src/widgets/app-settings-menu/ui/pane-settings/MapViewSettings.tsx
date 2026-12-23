import { useNavigate } from '@tanstack/react-router';
import { Play } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useArrivingVaultIdentityScope, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { requestGrowthReplay } from '@/shared/lib/map-canvas/growth-replay-request';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { Chip } from '@/shared/ui/controls/controls';
import { withRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { armMapLayoutMorph, type MapLayoutView } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { readMapView, useHexRelief, useMapView, writeHexRelief, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { DETAIL_TOGGLE_CHIP, SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

/** Every view in segment order, the order of the map's View menu. */
const VIEW_ORDER: readonly MapLayoutView[] = ['flat', 'hex', 'neural'];

/** The two addresses that show the map: its own and the app's first screen. */
const MAP_PATH = /^\/[a-z]{2}(\/topology)?\/?$/;

/** Moves the map as its own view picker does, so the layout morphs rather than jumps. */
function chooseMapView(next: MapLayoutView) {
  if (next !== readMapView()) armMapLayoutMorph();
  writeMapView(next);
}

/**
 * The map's view and the Hex relief: the same stored values the map's own controls write. The
 * relief row shows only while Hex is the view. The last row plays the order the concepts were made.
 */
export function MapViewSettings({ onClose }: { onClose: (returnFocus: boolean) => void }) {
  const t = useTranslations('settingsGathered');
  const view = useMapView();
  const relief = useHexRelief();
  const reducedMotion = usePrefersReducedMotion();
  const hasMap = contentsOfFolder(useLocalVaultState('manifest').manifest).conceptCount > 0;
  // Named as the map names its folder, so another folder's map never plays this request.
  const sessionFolder = useVaultSessionIdentityScope();
  const folder = useArrivingVaultIdentityScope() ?? sessionFolder;
  const navigate = useNavigate({ from: '/$locale' });

  /** Shows Flat, the one view that draws a concept appearing, and plays there. */
  const replay = () => {
    const onMap = MAP_PATH.test(window.location.pathname);
    onClose(onMap);
    writeMapView('flat');
    requestGrowthReplay(folder);
    if (!onMap) void navigate(withRouteFocus(DESTINATION_ADDRESS.map));
  };
  return (
    <SettingsGroup label={t('mapView.group')} testId="app-settings-map-view-group">
      <SettingsRow
        settingId="map-view"
        testId="app-settings-map-view-row"
        label={t('mapView.viewLabel')}
        caption={t('mapView.viewCaption')}
        control={
          <SegmentedControl
            ariaLabel={t('mapView.viewLabel')}
            value={view}
            onChange={chooseMapView}
            testId="app-settings-map-view"
            options={VIEW_ORDER.map((choice) => ({
              value: choice,
              label: t(`mapView.viewOption.${choice}`),
              testId: `app-settings-map-view-${choice}`,
            }))}
          />
        }
      />
      {view === 'hex' ? (
        <SettingsRow
          settingId="hex-relief"
          testId="app-settings-hex-relief-row"
          label={t('mapView.reliefLabel')}
          caption={t('mapView.reliefCaption')}
          control={
            <SegmentSwitch
              ariaLabel={t('mapView.reliefLabel')}
              value={relief}
              onChange={writeHexRelief}
              testId="app-settings-hex-relief"
              options={[
                { value: true, label: t('on') },
                { value: false, label: t('off') },
              ]}
            />
          }
        />
      ) : null}
      <SettingsRow
        settingId="replay-growth"
        testId="app-settings-replay-growth-row"
        label={t('mapView.replayLabel')}
        caption={reducedMotion ? t('mapView.replayReducedMotion') : t('mapView.replayCaption')}
        control={
          <Chip size="lg" tone="secondary" data-testid="app-settings-replay-growth" disabled={reducedMotion || !hasMap} onClick={replay} className={DETAIL_TOGGLE_CHIP}>
            <Play size={ICON_SIZE.sm} aria-hidden />
            {t('mapView.replayAction')}
          </Chip>
        }
      />
    </SettingsGroup>
  );
}
