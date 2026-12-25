/**
 * The codes of a step Atlas did not begin because of Git's settings: those `is_refused_by_settings`
 * in `src-tauri/crates/git-calls/src/runner.rs` keeps, and `NO_IDENTITY` in `own_commit.rs` beside it. `failures` has a
 * sentence for each.
 */
const CODES = ['git-repository-filter', 'git-conditional-settings', 'git-filters-unread', 'git-identity-missing'] as const;

export type SettingsRefusal = (typeof CODES)[number];

export function isSettingsRefusal(code: string | null): code is SettingsRefusal {
  return (CODES as readonly (string | null)[]).includes(code);
}
