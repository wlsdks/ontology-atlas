import type { useTranslations } from 'use-intl';

import type { useToast } from '@/shared/ui';

import { copyFailureWord } from '../lib/sources/copy-failure-word';
import { IMPORT_OFFER } from './use-take-back-import';
import { summarizeAddSources, type AddSourcesOutcome, type SourceCopyJob } from '../lib/sources/add-sources';

interface SourceToasts {
  t: ReturnType<typeof useTranslations<'library'>>;
  toast: ReturnType<typeof useToast>;
}

/** A failed Add files names this many files, then counts the rest. */
const FAILED_NAMES_SHOWN = 5;

/** What a finished Add files says (without the added count where the screen itself says it): how many were added, were already there, or could not be copied, each of those by name with its reason. */
export function reportAddedSources(outcome: AddSourcesOutcome, { t, toast }: SourceToasts, { isAddedShown = false } = {}): void {
  const { added, duplicate, failed } = summarizeAddSources(outcome);
  if (added > 0 && !isAddedShown) toast.show(t('sources.added', { count: added }), 'success');
  if (duplicate > 0) {
    const first = outcome.results.find((row) => row.status === 'duplicate');
    toast.show(t('sources.duplicate', { count: duplicate, path: first?.relativePath ?? '' }), 'info');
  }
  if (failed > 0) {
    const rows = outcome.results.filter((row) => row.status === 'failed');
    const named = rows.slice(0, FAILED_NAMES_SHOWN).map((row) => `${row.pickedName.normalize('NFC')}: ${t(`drop.failureReasons.${copyFailureWord(row.reason)}`)}`);
    const more = rows.length - named.length;
    toast.show(t('sources.failed', { count: failed }), 'error', undefined, { description: [...named, ...(more > 0 ? [`+${more}`] : [])].join(' · ') });
  }
}

/** An Add files that failed as a whole, with the reason in the words a failed copy's line uses. */
export function reportAddSourcesFailure(error: unknown, { t, toast }: SourceToasts): void {
  toast.show(t('sources.failedReason', { reason: t(`drop.failureReasons.${copyFailureWord(error)}`) }), 'error');
}

/** What a finished drop or Copy all says once its last file lands, with the way to take it back where the screen has one; skips and failures stay on its line. */
export function reportCopiedSources(job: SourceCopyJob, { t, toast }: SourceToasts, takeBack?: () => void): void {
  if (job.added > 0) toast.show(t('sources.added', { count: job.added }), 'success', takeBack && { label: t('sources.takeBack'), onClick: takeBack }, { offer: IMPORT_OFFER });
}
