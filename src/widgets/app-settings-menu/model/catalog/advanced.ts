import {
  DEFAULT_FRAME_METER,
  readFrameMeter,
  resetFrameMeter,
} from '@/shared/lib/preferences/canvas-appearance-preferences';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName } from '@/shared/lib/settings/value-names';

export const ADVANCED_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'frame-meter',
    section: 'advanced',
    labelKey: 'nav.settingsMenu.frameMeterLabel',
    preference: settingPreference({
      read: readFrameMeter,
      fallback: DEFAULT_FRAME_METER,
      reset: resetFrameMeter,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: switchName('nav.settingsMenu.frameMeterOn', 'nav.settingsMenu.frameMeterOff'),
  },
  { id: 'diagnostics', section: 'advanced', labelKey: 'settingsAbout.rows.diagnostics', keywordsKey: 'settingsAbout.keywords.diagnostics' },
  { id: 'logs', section: 'advanced', labelKey: 'settingsAbout.rows.logs', keywordsKey: 'settingsAbout.keywords.logs' },
];
