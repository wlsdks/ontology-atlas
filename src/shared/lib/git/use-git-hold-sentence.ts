import { useTranslations } from 'use-intl';
import { useCallback } from 'react';

import type { RecheckHoldReason } from '@/shared/contract/vault';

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

/** Where Atlas keeps marks while the default branch is checked out (`src-tauri/crates/document-recheck`). */
export const MARKS_BRANCH = 'atlas/recheck';
/** Git keeps branches as files, so a branch of one of these names leaves no room for `MARKS_BRANCH`. */
const isInItsWay = (detail: string) => detail === 'atlas' || detail.startsWith(`${MARKS_BRANCH}/`);

interface Hold {
  reason: RecheckHoldReason;
  detail: string;
}

/** Whether Git refused only for want of a name and email, which the page can ask for itself. */
export const isForWantOfName = (hold: Hold | null | undefined): boolean =>
  hold?.reason === 'git' && isKnown(hold.detail) && HOLDS[hold.detail] === 'git-identity-asked';

const isKnown = (detail: string): detail is keyof typeof HOLDS => Object.hasOwn(HOLDS, detail);

/** The reader's sentence for a hold that is not the default branch's own; words nothing here knows never reach the screen. */
export function useGitHoldSentence(): (hold: Hold | null | undefined) => string {
  const t = useTranslations('failures');
  const aside = useTranslations('changeBriefing.recheck.aside');
  return useCallback((hold) => {
    if (hold?.reason === 'aside') {
      if (hold.detail === MARKS_BRANCH) return aside('foreign', { branch: MARKS_BRANCH });
      return isInItsWay(hold.detail) ? aside('inTheWay', { branch: MARKS_BRANCH, other: hold.detail }) : aside('open', { branch: MARKS_BRANCH, folder: hold.detail });
    }
    return t(hold && isKnown(hold.detail) ? HOLDS[hold.detail] : 'git-not-ready');
  }, [aside, t]);
}
