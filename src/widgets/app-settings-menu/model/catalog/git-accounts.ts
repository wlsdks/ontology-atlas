import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';

export const GIT_ACCOUNTS_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'git-accounts',
    section: 'gitAccounts',
    labelKey: 'nav.settingsMenu.section.gitAccounts',
    keywordsKey: 'atlasGit.account.keywords',
  },
];
