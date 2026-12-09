import {
  DEFAULT_COMPILE_BRAIN,
  forgetCompileBrain,
  readCompileBrain,
} from '@/shared/lib/preferences/compile-brain-preference';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

import { settingPreference } from '../setting-preference';
import type { SettingsCatalogEntry } from './settings-catalog-entry';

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
  },
];
