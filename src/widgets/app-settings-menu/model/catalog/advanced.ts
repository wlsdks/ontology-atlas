import {
  DEFAULT_FRAME_METER,
  readFrameMeter,
  resetFrameMeter,
} from '@/shared/lib/preferences/canvas-appearance-preferences';
import {
  isGuideAutoStartChanged,
  resetGuideAutoStart,
  subscribeGuideAutoStart,
} from '@/shared/lib/preferences/guide-auto-start';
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
  {
    id: 'screen-guides',
    section: 'advanced',
    labelKey: 'settingsScreen.guidesLabel',
    // Every binding is read on call: a screen test that mocks this module mocks only its hooks.
    preference: {
      isChanged: () => isGuideAutoStartChanged(),
      reset: () => resetGuideAutoStart(),
      subscribe: (onChange) => subscribeGuideAutoStart(onChange),
    },
  },
  { id: 'diagnostics', section: 'advanced', labelKey: 'settingsAbout.rows.diagnostics', keywordsKey: 'settingsAbout.keywords.diagnostics' },
  { id: 'logs', section: 'advanced', labelKey: 'settingsAbout.rows.logs', keywordsKey: 'settingsAbout.keywords.logs' },
];
