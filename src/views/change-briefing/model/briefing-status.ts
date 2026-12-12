import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';

export type BriefingStatus = 'invalidRange' | 'readError' | 'loading' | 'stale' | 'noHistory' | 'noCommits' | 'noSource' | 'sourceUngranted' | 'sourceUnavailable' | 'empty';

/** What the Changes page states instead of commits, or null when it shows them; each answer names its own cause. */
export function briefingStatus({ root, hasRange, error, loading, data }: { root: string | null; hasRange: boolean; error: boolean; loading: boolean; data: ChangeBriefing | null }): BriefingStatus | null {
  if (!root) return null;
  if (!hasRange) return 'invalidRange';
  if (error) return 'readError';
  if (loading) return 'loading';
  switch (data?.status) {
    case 'stale': return 'stale';
    case 'no-history': return 'noHistory';
    case 'no-commits': return 'noCommits';
    case 'no-source': return 'noSource';
    case 'ungranted': return 'sourceUngranted';
    case 'measured': return data.commits.length ? null : 'empty';
    case 'partial': return null;
    default: return 'sourceUnavailable';
  }
}

/** Statuses a person settles by choosing the code folder: none connected, its grant lost, or unreadable. */
export const needsSourceChoice = (status: BriefingStatus | null): boolean => status === 'noSource' || status === 'sourceUngranted' || status === 'sourceUnavailable';

/** Statuses where a read was attempted and failed: the digest shows them as one centred stage with its way forward. */
export const isReadFailure = (status: BriefingStatus | null): status is 'readError' | 'stale' | 'sourceUnavailable' =>
  status === 'readError' || status === 'stale' || status === 'sourceUnavailable';

/**
 * What a partial read says above the digest: how many of the newest changes it counted when a
 * commit or byte limit cut it, `limited` for any other cause, or null for a complete read.
 */
export function digestPartialCount(data: Pick<ChangeBriefing, 'status' | 'partialReasons' | 'commits'> | null): number | 'limited' | null {
  if (data?.status !== 'partial') return null;
  return data.partialReasons.some(reason => reason === 'commit-limit' || reason === 'byte-limit') ? data.commits.length : 'limited';
}
