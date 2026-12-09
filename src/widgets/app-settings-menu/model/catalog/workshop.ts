import {
  filePulseRead,
  loadRead,
  sessionListRead,
  sessionNamesRead,
  workshopArrangement,
} from '@/shared/lib/preferences/work-status-preferences';

import { definedSettingPreference } from '../setting-preference';
import type { SettingsCatalogEntry } from './settings-catalog-entry';

export const WORKSHOP_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'workshop-arrange',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.arrangeLabel',
    keywordsKey: 'settingsGathered.workshop.arrangeKeywords',
    preference: definedSettingPreference(workshopArrangement),
  },
  {
    id: 'workshop-read-sessions',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.sessions.label',
    keywordsKey: 'settingsGathered.workshop.sessions.keywords',
    preference: definedSettingPreference(sessionListRead),
  },
  {
    id: 'workshop-read-names',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.names.label',
    keywordsKey: 'settingsGathered.workshop.names.keywords',
    preference: definedSettingPreference(sessionNamesRead),
  },
  {
    id: 'workshop-read-pulse',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.pulse.label',
    keywordsKey: 'settingsGathered.workshop.pulse.keywords',
    preference: definedSettingPreference(filePulseRead),
  },
  {
    id: 'workshop-read-load',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.load.label',
    keywordsKey: 'settingsGathered.workshop.load.keywords',
    preference: definedSettingPreference(loadRead),
  },
];
