/**
 * The codes `is_refused_by_settings` in `src-tauri/src/git/runner.rs` keeps: Atlas started no Git
 * because of the repository's own settings. `failures` has a sentence for each.
 */
const CODES = ['git-repository-filter', 'git-conditional-settings', 'git-filters-unread'] as const;

export type SettingsRefusal = (typeof CODES)[number];

export function isSettingsRefusal(code: string | null): code is SettingsRefusal {
  return (CODES as readonly (string | null)[]).includes(code);
}
