import type { useTranslations } from 'use-intl';

import type { useToast } from '@/shared/ui';

import { summarizeAddSources, type AddSourcesOutcome, type SourceCopyJob } from '../lib/sources/add-sources';

interface SourceToasts {
  t: ReturnType<typeof useTranslations<'library'>>;
  toast: ReturnType<typeof useToast>;
}

/** What a finished Add files says: how many were added, were already there, or could not be copied. */
export function reportAddedSources(outcome: AddSourcesOutcome, { t, toast }: SourceToasts): void {
  const { added, duplicate, failed } = summarizeAddSources(outcome);
  if (added > 0) toast.show(t('sources.added', { count: added }), 'success');
  if (duplicate > 0) {
    const first = outcome.results.find((row) => row.status === 'duplicate');
    toast.show(t('sources.duplicate', { count: duplicate, path: first?.relativePath ?? '' }), 'info');
  }
  if (failed > 0) toast.show(t('sources.failed', { count: failed }), 'error');
}

/** An Add files that failed as a whole, with the reason the copy gave. */
export function reportAddSourcesFailure(error: unknown, { t, toast }: SourceToasts): void {
  toast.show(t('sources.failedReason', { reason: error instanceof Error ? error.message : String(error) }), 'error');
}

/** What a finished drop or Copy all says once its last file lands; skips and failures stay on its line. */
export function reportCopiedSources(job: SourceCopyJob, { t, toast }: SourceToasts): void {
  if (job.added > 0) toast.show(t('sources.added', { count: job.added }), 'success');
}
