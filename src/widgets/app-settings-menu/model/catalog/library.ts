import {
  DEFAULT_COMPILE_BRAIN,
  forgetCompileBrain,
  readCompileBrain,
} from '@/shared/lib/preferences/compile-brain-preference';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { tableName } from '@/shared/lib/settings/value-names';

export const LIBRARY_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'compile-brain',
    section: 'library',
    labelKey: 'settingsGathered.library.brainLabel',
    keywordsKey: 'settingsGathered.library.brainKeywords',
    preference: settingPreference({
      read: readCompileBrain,
      fallback: DEFAULT_COMPILE_BRAIN,
      reset: forgetCompileBrain,
      subscribe: subscribeToPreferenceChange,
    }),
    valueName: tableName({ agent: 'settingsGathered.library.brainAgent', local: 'settingsGathered.library.brainLocal' }),
  },
];
