import { updateAutoCheckPreference } from '@/features/app-update';
import {
  DEFAULT_FRAME_METER,
  readFrameMeter,
  resetFrameMeter,
} from '@/shared/lib/preferences/canvas-appearance-preferences';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { definedSettingPreference, settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName, tableName } from '@/shared/lib/settings/value-names';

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
  { id: 'source', section: 'about', labelKey: 'settingsAbout.rows.source', keywordsKey: 'settingsAbout.keywords.source' },
  { id: 'licences', section: 'about', labelKey: 'settingsAbout.rows.licences', keywordsKey: 'settingsAbout.keywords.licences' },
  { id: 'diagnostics', section: 'about', labelKey: 'settingsAbout.rows.diagnostics', keywordsKey: 'settingsAbout.keywords.diagnostics' },
  { id: 'logs', section: 'about', labelKey: 'settingsAbout.rows.logs', keywordsKey: 'settingsAbout.keywords.logs' },
  {
    id: 'frame-meter',
    section: 'about',
    labelKey: 'nav.settingsMenu.frameMeterLabel',
    preference: settingPreference({
      read: readFrameMeter,
      fallback: DEFAULT_FRAME_METER,
      reset: resetFrameMeter,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: switchName('nav.settingsMenu.frameMeterOn', 'nav.settingsMenu.frameMeterOff'),
  },
];
