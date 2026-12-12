import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { armMapLayoutMorph, type MapLayoutView } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { readMapView, useHexRelief, useMapView, writeHexRelief, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

/** Every view in segment order. Hex and the 3D tree are listed only while one of them is current. */
const VIEW_ORDER: readonly MapLayoutView[] = ['flat', 'hex', '3d', 'neural'];

/** The views this row offers, as the map's View menu does; a link or an older stored choice still opens the others. */
const OFFERED: ReadonlySet<MapLayoutView> = new Set(['flat', 'neural']);

/** Moves the map as its own view picker does, so the layout morphs rather than jumps. */
function chooseMapView(next: MapLayoutView) {
  if (next !== readMapView()) armMapLayoutMorph();
  writeMapView(next);
}

/**
 * The map's view and the Hex relief: the same stored values the map's own controls write. A view
 * no longer offered keeps its segment while this pane stays open once it has been current, so
 * arrowing off Hex can come back; the relief row shows only while Hex is the view.
 */
export function MapViewSettings() {
  const t = useTranslations('settingsGathered');
  const view = useMapView();
  const relief = useHexRelief();
  const [kept, setKept] = useState<MapLayoutView | null>(null);
  if (!OFFERED.has(view) && kept !== view) setKept(view);
  const views = VIEW_ORDER.filter((choice) => OFFERED.has(choice) || choice === view || choice === kept);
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
            options={views.map((choice) => ({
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
    </SettingsGroup>
  );
}
