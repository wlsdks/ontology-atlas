import {
  DEFAULT_CANVAS_BACKGROUND,
  readCanvasBackground,
  resetCanvasBackground,
} from '@/shared/lib/preferences/canvas-appearance-preferences';
import { expandFieldsChanged, resetExpandFields } from '@/shared/lib/preferences/expand-preferences';
import { footprintFieldsChanged, resetFootprintFields } from '@/shared/lib/preferences/footprint-preferences';
import {
  DEFAULT_MAP_SPEED,
  readMapDragSpeed,
  readMapZoomSpeed,
  resetMapDragSpeed,
  resetMapZoomSpeed,
} from '@/shared/lib/preferences/map-navigation-speed-preferences';
import {
  DEFAULT_HEX_RELIEF,
  DEFAULT_MAP_VIEW,
  readHexRelief,
  readMapView,
  writeHexRelief,
  writeMapView,
} from '@/shared/lib/preferences/map-view-preferences';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { settingPreference, type SettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry, SettingValueName } from '@/shared/lib/settings/settings-entry';
import { choiceName, switchName } from '@/shared/lib/settings/value-names';

/** One stored object behind several rows: each row owns some of its fields. */
function fieldsPreference<K>(
  fields: readonly K[],
  changed: (fields: readonly K[]) => boolean,
  reset: (fields: readonly K[]) => void,
): SettingPreference {
  return {
    isChanged: () => changed(fields),
    reset: () => reset(fields),
    subscribe: subscribeToPreferenceChange,
  };
}

/** Hex relief has a row only while Hex is the map's view. */
const hexIsTheView = (): boolean => readMapView() === 'hex';

/**
 * Hex relief reads as changed only while its row is drawn: an entry in the changed list must open
 * onto its row. The stored pose is kept for the next visit to Hex.
 */
function whileHexIsTheView(preference: SettingPreference): SettingPreference {
  return { ...preference, isChanged: () => hexIsTheView() && preference.isChanged() };
}

/** A speed by its multiple, as its option reads. */
function speedName(value: unknown): SettingValueName | null {
  return typeof value === 'number' ? { key: 'nav.settingsMenu.mapSpeedOption', values: { speed: value } } : null;
}

export const MAP_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'map-view',
    section: 'map',
    labelKey: 'settingsGathered.mapView.viewLabel',
    keywordsKey: 'settingsGathered.mapView.viewKeywords',
    preference: settingPreference({
      read: readMapView,
      fallback: DEFAULT_MAP_VIEW,
      reset: () => writeMapView(DEFAULT_MAP_VIEW),
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: choiceName('settingsGathered.mapView.viewOption'),
  },
  {
    id: 'hex-relief',
    section: 'map',
    labelKey: 'settingsGathered.mapView.reliefLabel',
    keywordsKey: 'settingsGathered.mapView.reliefKeywords',
    preference: whileHexIsTheView(
      settingPreference({
        read: readHexRelief,
        fallback: DEFAULT_HEX_RELIEF,
        reset: () => writeHexRelief(DEFAULT_HEX_RELIEF),
        subscribe: subscribeToPreferenceChange,
      }),
    ),
    valueName: switchName('settingsGathered.on', 'settingsGathered.off'),
    available: hexIsTheView,
  },
  {
    id: 'replay-growth',
    section: 'map',
    labelKey: 'settingsGathered.mapView.replayLabel',
    keywordsKey: 'settingsGathered.mapView.replayKeywords',
  },
  {
    id: 'canvas-background',
    section: 'map',
    labelKey: 'nav.settingsMenu.canvasBgLabel',
    preference: settingPreference({
      read: readCanvasBackground,
      fallback: DEFAULT_CANVAS_BACKGROUND,
      reset: resetCanvasBackground,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: choiceName('nav.settingsMenu.canvasBg'),
  },
  {
    id: 'pan-speed',
    section: 'map',
    labelKey: 'nav.settingsMenu.mapDragSpeedLabel',
    preference: settingPreference({
      read: readMapDragSpeed,
      fallback: DEFAULT_MAP_SPEED,
      reset: resetMapDragSpeed,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: speedName,
  },
  {
    id: 'zoom-speed',
    section: 'map',
    labelKey: 'nav.settingsMenu.mapZoomSpeedLabel',
    preference: settingPreference({
      read: readMapZoomSpeed,
      fallback: DEFAULT_MAP_SPEED,
      reset: resetMapZoomSpeed,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: speedName,
  },
  { id: 'index-default', section: 'map', labelKey: 'nav.settingsMenu.indexDefaultLabel' },
  {
    id: 'expand-affordance',
    section: 'map',
    labelKey: 'nav.settingsMenu.expand.affordanceLabel',
    preference: fieldsPreference(['affordance'], expandFieldsChanged, resetExpandFields),
  },
  {
    id: 'expand-structure',
    section: 'map',
    labelKey: 'nav.settingsMenu.expand.structureLabel',
    preference: fieldsPreference(['structure'], expandFieldsChanged, resetExpandFields),
  },
  {
    id: 'expand-counts',
    section: 'map',
    labelKey: 'nav.settingsMenu.expand.detailShow',
    preference: fieldsPreference(
      ['batchSize', 'labelAttempts', 'maxOpenParents'],
      expandFieldsChanged,
      resetExpandFields,
    ),
  },
  {
    id: 'footprint-strength',
    section: 'map',
    labelKey: 'nav.settingsMenu.footprint.presetLabel',
    preference: fieldsPreference(['size', 'opacity'], footprintFieldsChanged, resetFootprintFields),
  },
  {
    id: 'footprint-detail',
    section: 'map',
    labelKey: 'nav.settingsMenu.footprint.detailShow',
    preference: fieldsPreference(['tone', 'gap'], footprintFieldsChanged, resetFootprintFields),
  },
];
