/**
 * The codes of a step Atlas did not begin because of Git's settings: those `is_refused_by_settings`
 * in `src-tauri/src/git/runner.rs` keeps, and `NO_IDENTITY` in `git/own_commit.rs`. `failures` has a
 * sentence for each.
 */
const CODES = ['git-repository-filter', 'git-conditional-settings', 'git-filters-unread', 'git-identity-missing'] as const;

export type SettingsRefusal = (typeof CODES)[number];

export function isSettingsRefusal(code: string | null): code is SettingsRefusal {
  return (CODES as readonly (string | null)[]).includes(code);
}
