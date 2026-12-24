import type { useTranslations } from 'use-intl';

import type { useToast } from '@/shared/ui';

import { copyFailureWord } from '../lib/sources/copy-failure-word';
import { importOfferOf } from './use-take-back-import';
import { summarizeAddSources, type AddSourcesOutcome, type SourceCopyJob } from '../lib/sources/add-sources';

interface SourceToasts {
  t: ReturnType<typeof useTranslations<'library'>>;
  toast: ReturnType<typeof useToast>;
}

/** A failed Add files names this many files, then counts the rest. */
const FAILED_NAMES_SHOWN = 5;

/** What the last Add files could not copy: the next one's own outcome takes its place. */
const COPY_FAILURE = 'sources-copy-failure';

/** One press fits a notice, and it is Undo: the one that runs out. */
function showAdded(count: number, importId: string | null, undo: (() => void) | undefined, { t, toast }: SourceToasts): void {
  const action = undo && { label: t('sources.takeBack'), onClick: undo };
  toast.show(t('sources.added', { count }), 'success', action, importId === null ? undefined : { offer: importOfferOf(importId) });
}

/** What a finished Add files says (without the added count where the screen itself says it): how many were added, were already there, or could not be copied, each of those by name with its reason. */
export function reportAddedSources(outcome: AddSourcesOutcome, { t, toast }: SourceToasts, { isAddedShown = false, undo }: { isAddedShown?: boolean; undo?: () => void } = {}): void {
  const { added, duplicate, failed } = summarizeAddSources(outcome);
  if (added > 0 && !isAddedShown) showAdded(added, outcome.importId, undo, { t, toast });
  if (duplicate > 0) {
    const first = outcome.results.find((row) => row.status === 'duplicate');
    toast.show(t('sources.duplicate', { count: duplicate, path: first?.relativePath ?? '' }), 'info');
  }
  if (failed === 0) toast.dismiss(COPY_FAILURE);
  else {
    const rows = outcome.results.filter((row) => row.status === 'failed');
    const named = rows.slice(0, FAILED_NAMES_SHOWN).map((row) => `${row.pickedName.normalize('NFC')}: ${t(`drop.failureReasons.${copyFailureWord(row.reason)}`)}`);
    const more = rows.length - named.length;
    toast.show(t('sources.failed', { count: failed }), 'error', undefined, { offer: COPY_FAILURE, description: [...named, ...(more > 0 ? [`+${more}`] : [])].join(' · ') });
  }
}

/** An Add files that failed as a whole, with the reason in the words a failed copy's line uses. */
export function reportAddSourcesFailure(error: unknown, { t, toast }: SourceToasts): void {
  toast.show(t('sources.failedReason', { reason: t(`drop.failureReasons.${copyFailureWord(error)}`) }), 'error', undefined, { offer: COPY_FAILURE });
}

/** What a finished drop or Copy all says once its last file lands, with the way to take it back; skips and failures stay on its line. */
export function reportCopiedSources(job: SourceCopyJob, { t, toast }: SourceToasts, undo: (() => void) | undefined): void {
  if (job.added > 0) showAdded(job.added, job.id, undo, { t, toast });
}
