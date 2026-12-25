import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import type { ReleaseReading } from './use-release-reading';

export type BriefingStatus = 'invalidRange' | 'readError' | 'loading' | 'stale' | 'gitRefused' | 'notRepository' | 'noCommits' | 'noSource' | 'sourceUngranted' | 'sourceUngrantedNewer' | 'sourceUnavailable' | 'empty' | 'noTags';

/** What the Changes page states instead of commits, or null when it shows them; each answer names its own cause. */
export function briefingStatus({ root, hasRange, error, loading, data }: { root: string | null; hasRange: boolean; error: boolean; loading: boolean; data: Pick<ChangeBriefing, 'status' | 'commits'> | null }): BriefingStatus | null {
  if (!root) return null;
  if (!hasRange) return 'invalidRange';
  if (error) return 'readError';
  if (loading) return 'loading';
  switch (data?.status) {
    case 'stale': return 'stale';
    case 'git-refused': return 'gitRefused';
    case 'not-repository': return 'notRepository';
    case 'no-commits': return 'noCommits';
    case 'no-source': return 'noSource';
    case 'ungranted': return 'sourceUngranted';
    case 'ungranted-newer': return 'sourceUngrantedNewer';
    case 'measured': return data.commits.length ? null : 'empty';
    case 'partial': return null;
    default: return 'sourceUnavailable';
  }
}

/**
 * What Changes states by release instead of commits. The commits are a chosen release's span, so
 * until there is one the answer is the release list's own: still reading, no tag, or why it failed.
 */
export function releaseStatus(root: string | null, { list, listError, span, spanError, walkFailed }: Pick<ReleaseReading, 'list' | 'listError' | 'span' | 'spanError' | 'walkFailed'>): BriefingStatus | null {
  const state = { root, hasRange: true, error: false, loading: false };
  if (listError || spanError) return briefingStatus({ ...state, error: true, data: null });
  if (!list) return briefingStatus({ ...state, loading: true, data: null });
  const failed = list.status === 'measured' || list.status === 'partial' ? walkFailed : list.status;
  if (span || failed) return briefingStatus({ ...state, data: span ?? { status: failed!, commits: [] } });
  return list.tags.length ? 'loading' : 'noTags';
}

/** The connected code folder is not granted: `Newer` when a newer Atlas wrote the grants, so choosing it holds until Atlas quits. */
export const isUngranted = (status: BriefingStatus | null): boolean =>
  status === 'sourceUngranted' || status === 'sourceUngrantedNewer';

/** Statuses a person settles by choosing the code folder: none connected, its grant lost, unreadable, or no repository. */
export const needsSourceChoice = (status: BriefingStatus | null): boolean =>
  status === 'noSource' || isUngranted(status) || status === 'sourceUnavailable' || status === 'notRepository';

/** Statuses where a read was attempted and failed: the digest shows them as one centred stage with its way forward. */
const READ_FAILURES = ['readError', 'stale', 'gitRefused', 'notRepository', 'sourceUnavailable'] as const;
export const isReadFailure = (status: BriefingStatus | null): status is (typeof READ_FAILURES)[number] =>
  status !== null && (READ_FAILURES as readonly BriefingStatus[]).includes(status);

/**
 * What a partial read says above the digest: how many of the newest changes it counted when a
 * commit or byte limit cut it, `history-cut` where the clone lacks what its oldest commit changed,
 * `limited` for any other cause, or null for a complete read.
 */
export function digestPartialCount(data: Pick<ChangeBriefing, 'status' | 'partialReasons' | 'commits'> | null): number | 'limited' | 'history-cut' | null {
  if (data?.status !== 'partial') return null;
  if (data.partialReasons.length > 0 && data.partialReasons.every(reason => reason === 'history-cut')) return 'history-cut';
  return data.partialReasons.some(reason => reason === 'commit-limit' || reason === 'byte-limit') ? data.commits.length : 'limited';
}
