import type { SettingsCatalogEntry } from './settings-catalog-entry';

export const ADVANCED_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'frame-meter', section: 'advanced', labelKey: 'nav.settingsMenu.frameMeterLabel' },
  { id: 'screen-guides', section: 'advanced', labelKey: 'settingsScreen.guidesLabel' },
  { id: 'diagnostics', section: 'advanced', labelKey: 'settingsAbout.rows.diagnostics', keywordsKey: 'settingsAbout.keywords.diagnostics' },
  { id: 'logs', section: 'advanced', labelKey: 'settingsAbout.rows.logs', keywordsKey: 'settingsAbout.keywords.logs' },
];
