import { useTranslations } from 'use-intl';
import { useCallback } from 'react';

/**
 * Why Git can make no commit, as `src-tauri/crates/document-recheck/src/recheck.rs` says it and as old lines of the run
 * history keep it, against the code `failures` has a sentence for.
 */
const HOLDS = {
  'no commit yet': 'git-no-commit',
  'detached HEAD': 'git-detached-head',
  'merge in progress': 'git-merge-open',
  'cherry-pick in progress': 'git-cherry-pick-open',
  'revert in progress': 'git-revert-open',
  'rebase in progress': 'git-rebase-open',
  'bisect in progress': 'git-bisect-open',
  'not a Git repository': 'git-not-a-repository',
  "a filter only this repository's own config names": 'git-repository-filter',
  "a signing program this repository's own config names": 'git-repository-signer',
  'no name or email for commits': 'git-identity-asked',
} as const;

/** Whether Git refused only for want of a name and email, which the page can ask for itself. */
export const isForWantOfName = (hold: { reason: 'branch' | 'git' | 'refused'; detail: string } | null | undefined): boolean =>
  hold?.reason === 'git' && isKnown(hold.detail) && HOLDS[hold.detail] === 'git-identity-asked';

const isKnown = (detail: string): detail is keyof typeof HOLDS => Object.hasOwn(HOLDS, detail);

/** The reader's sentence for a hold; words nothing here knows never reach the screen. */
export function useGitHoldSentence(): (detail: string | undefined) => string {
  const t = useTranslations('failures');
  return useCallback((detail) => t(detail !== undefined && isKnown(detail) ? HOLDS[detail] : 'git-not-ready'), [t]);
}
