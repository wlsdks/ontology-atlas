import { harnessPreference } from '@/shared/lib/harness-improve/harness-settings';
import { harnessImproveAvailable } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';
import {
  filePulseRead,
  loadRead,
  sessionListRead,
  sessionNamesRead,
} from '@/shared/lib/preferences/work-status-preferences';
import { definedSettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName, tableName } from '@/shared/lib/settings/value-names';
import { stepsRead } from '@/shared/lib/work-status/use-steps-read';
import { wordsRead } from '@/shared/lib/work-status/use-words-read';

const onOff = switchName('settingsGathered.on', 'settingsGathered.off');

export const PRIVACY_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'outbound',
    section: 'privacy',
    labelKey: 'settingsPrivacy.outbound.title',
    keywordsKey: 'settingsPrivacy.outbound.keywords',
  },
  {
    id: 'workshop-read-sessions',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.sessions.label',
    keywordsKey: 'settingsGathered.workshop.sessions.keywords',
    preference: definedSettingPreference(sessionListRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-names',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.names.label',
    keywordsKey: 'settingsGathered.workshop.names.keywords',
    preference: definedSettingPreference(sessionNamesRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-steps',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.steps.label',
    keywordsKey: 'settingsGathered.workshop.steps.keywords',
    preference: definedSettingPreference(stepsRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-words',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.words.label',
    keywordsKey: 'settingsGathered.workshop.words.keywords',
    preference: definedSettingPreference(wordsRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-pulse',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.pulse.label',
    keywordsKey: 'settingsGathered.workshop.pulse.keywords',
    preference: definedSettingPreference(filePulseRead),
    valueName: onOff,
  },
  {
    id: 'workshop-read-load',
    section: 'privacy',
    labelKey: 'settingsGathered.workshop.load.label',
    keywordsKey: 'settingsGathered.workshop.load.keywords',
    preference: definedSettingPreference(loadRead),
    valueName: onOff,
  },
  {
    id: 'allowances',
    section: 'privacy',
    labelKey: 'settingsPrivacy.allowances.title',
    keywordsKey: 'settingsPrivacy.allowances.keywords',
  },
  {
    id: 'stored-here',
    section: 'privacy',
    labelKey: 'settingsPrivacy.storedHere.title',
    keywordsKey: 'settingsPrivacy.storedHere.keywords',
  },
  {
    id: 'vault-index',
    section: 'privacy',
    labelKey: 'settingsPrivacy.storedHere.switchLabel',
    keywordsKey: 'settingsPrivacy.storedHere.keywords',
    preference: definedSettingPreference(vaultIndexPreference),
    valueName: tableName({ on: 'settingsPrivacy.storedHere.on', off: 'settingsPrivacy.storedHere.off' }),
    resetsAlone: true,
  },
  {
    id: 'harness-check',
    section: 'privacy',
    labelKey: 'settingsPrivacy.storedHere.harnessSwitch',
    keywordsKey: 'settingsPrivacy.storedHere.keywords',
    preference: harnessPreference('enabled'),
    valueName: switchName('settingsPrivacy.storedHere.on', 'settingsPrivacy.storedHere.off'),
    resetsAlone: true,
    available: harnessImproveAvailable,
  },
  {
    id: 'harness-retention',
    section: 'privacy',
    labelKey: 'settingsPrivacy.storedHere.harnessRetention',
    keywordsKey: 'settingsPrivacy.storedHere.keywords',
    preference: harnessPreference('retention'),
    valueName: tableName({
      d30: 'settingsPrivacy.storedHere.harnessRetention30',
      d120: 'settingsPrivacy.storedHere.harnessRetention120',
      d365: 'settingsPrivacy.storedHere.harnessRetention365',
      off: 'settingsPrivacy.storedHere.harnessRetentionOff',
    }),
    resetsAlone: true,
    available: harnessImproveAvailable,
  },
  {
    id: 'recent-folders',
    section: 'privacy',
    labelKey: 'settingsPrivacy.recent.label',
    keywordsKey: 'settingsPrivacy.recent.keywords',
  },
];
