import type { SettingsCatalogEntry } from './settings-catalog-entry';

export const MAP_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'canvas-background', section: 'map', labelKey: 'nav.settingsMenu.canvasBgLabel' },
  { id: 'pan-speed', section: 'map', labelKey: 'nav.settingsMenu.mapDragSpeedLabel' },
  { id: 'zoom-speed', section: 'map', labelKey: 'nav.settingsMenu.mapZoomSpeedLabel' },
  { id: 'index-default', section: 'map', labelKey: 'nav.settingsMenu.indexDefaultLabel' },
  { id: 'expand-affordance', section: 'map', labelKey: 'nav.settingsMenu.expand.affordanceLabel' },
  { id: 'expand-structure', section: 'map', labelKey: 'nav.settingsMenu.expand.structureLabel' },
  { id: 'expand-counts', section: 'map', labelKey: 'nav.settingsMenu.expand.detailShow' },
  { id: 'footprint-strength', section: 'map', labelKey: 'nav.settingsMenu.footprint.presetLabel' },
  { id: 'footprint-detail', section: 'map', labelKey: 'nav.settingsMenu.footprint.detailShow' },
];
