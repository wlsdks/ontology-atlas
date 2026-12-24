import { updateAutoCheckPreference } from '@/features/app-update';
import { definedSettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { tableName } from '@/shared/lib/settings/value-names';

export const ABOUT_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'version', section: 'about', labelKey: 'settingsAbout.rows.version', keywordsKey: 'settingsAbout.keywords.version' },
  { id: 'update-check', section: 'about', labelKey: 'settingsAbout.rows.updateCheck', keywordsKey: 'settingsAbout.keywords.updateCheck' },
  {
    id: 'update-auto',
    section: 'about',
    labelKey: 'settingsAbout.rows.updateAuto',
    keywordsKey: 'settingsAbout.keywords.updateAuto',
    preference: definedSettingPreference(updateAutoCheckPreference),
    valueName: tableName({ on: 'settingsAbout.on', off: 'settingsAbout.off' }),
  },
  { id: 'whats-new', section: 'about', labelKey: 'settingsAbout.rows.whatsNew', keywordsKey: 'settingsAbout.keywords.whatsNew', address: { to: '/$locale/changelog/' } },
  { id: 'keyboard-shortcuts', section: 'about', labelKey: 'settingsAbout.rows.keyboardShortcuts', keywordsKey: 'settingsAbout.keywords.keyboardShortcuts' },
  { id: 'source', section: 'about', labelKey: 'settingsAbout.rows.source', keywordsKey: 'settingsAbout.keywords.source' },
  { id: 'licences', section: 'about', labelKey: 'settingsAbout.rows.licences', keywordsKey: 'settingsAbout.keywords.licences' },
];
