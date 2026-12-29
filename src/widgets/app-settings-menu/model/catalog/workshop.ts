import {
  filePulseRead,
  loadRead,
  sessionListRead,
  sessionNamesRead,
} from '@/shared/lib/preferences/work-status-preferences';
import { stepsRead } from '@/shared/lib/work-status/use-steps-read';
import { wordsRead } from '@/shared/lib/work-status/use-words-read';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { withSearch } from '@/shared/lib/navigation/app-address';
import { definedSettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName } from '@/shared/lib/settings/value-names';

const onOff = switchName('settingsGathered.on', 'settingsGathered.off');

/** Work with the panel of this computer over it, where the amount is picked. */
export const THIS_COMPUTER_ADDRESS = withSearch(DESTINATION_ADDRESS.workStatus, { view: 'resources' });

/** Atlas clears build cache on a Mac alone. */
export const clearsBuildCache = (): boolean => hostPlatformFrom(navigator.userAgent) === 'macos';

export const WORKSHOP_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'workshop-open',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.openLabel',
    keywordsKey: 'settingsGathered.workshop.openKeywords',
    address: DESTINATION_ADDRESS.workStatus,
  },
  {
    id: 'workshop-auto-clear',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.autoClear.label',
    keywordsKey: 'settingsGathered.workshop.autoClear.keywords',
    address: THIS_COMPUTER_ADDRESS,
    available: clearsBuildCache,
  },
  {
    id: 'workshop-read-sessions',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.sessions.label',
    keywordsKey: 'settingsGathered.workshop.sessions.keywords',
    preference: definedSettingPreference(sessionListRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-names',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.names.label',
    keywordsKey: 'settingsGathered.workshop.names.keywords',
    preference: definedSettingPreference(sessionNamesRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-steps',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.steps.label',
    keywordsKey: 'settingsGathered.workshop.steps.keywords',
    preference: definedSettingPreference(stepsRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-words',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.words.label',
    keywordsKey: 'settingsGathered.workshop.words.keywords',
    preference: definedSettingPreference(wordsRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-pulse',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.pulse.label',
    keywordsKey: 'settingsGathered.workshop.pulse.keywords',
    preference: definedSettingPreference(filePulseRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-load',
    section: 'workshop',
    labelKey: 'settingsGathered.workshop.load.label',
    keywordsKey: 'settingsGathered.workshop.load.keywords',
    preference: definedSettingPreference(loadRead),
    valueName: onOff,
  },
];
