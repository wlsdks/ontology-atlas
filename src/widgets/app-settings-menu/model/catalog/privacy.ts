import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';

export const PRIVACY_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'outbound',
    section: 'privacy',
    labelKey: 'settingsPrivacy.outbound.title',
    keywordsKey: 'settingsPrivacy.outbound.keywords',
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
    id: 'recent-folders',
    section: 'privacy',
    labelKey: 'settingsPrivacy.recent.label',
    keywordsKey: 'settingsPrivacy.recent.keywords',
  },
];
