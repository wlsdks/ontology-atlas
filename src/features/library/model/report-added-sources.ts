import type { useTranslations } from 'use-intl';

import type { useToast } from '@/shared/ui';

import { copyFailureWord } from '../lib/sources/copy-failure-word';
import { importOfferOf } from './use-take-back-import';
import { summarizeAddSources, type AddSourcesOutcome, type SourceCopyJob } from '../lib/sources/add-sources';

interface SourceToasts {
  t: ReturnType<typeof useTranslations<'library'>>;
  toast: ReturnType<typeof useToast>;
}

/** A notice names this many files, then counts the rest. */
const NAMES_SHOWN = 5;

const named = (names: readonly string[]) =>
  [...names.slice(0, NAMES_SHOWN), ...(names.length > NAMES_SHOWN ? [`+${names.length - NAMES_SHOWN}`] : [])].join(' · ');

const fileName = (path: string) => path.slice(path.lastIndexOf('/') + 1).normalize('NFC');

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
    const pairs = outcome.results
      .filter((row) => row.status === 'duplicate')
      .map((row) => ({ file: row.pickedName.normalize('NFC'), same: fileName(row.relativePath ?? row.pickedName) }));
    if (pairs.length === 1) toast.show(t('sources.duplicateOne', pairs[0]!), 'info');
    else toast.show(t('sources.duplicate', { count: duplicate }), 'info', undefined, { description: named(pairs.map(({ file, same }) => (file === same ? file : `${file} = ${same}`))) });
  }
  if (failed === 0) toast.dismiss(COPY_FAILURE);
  else {
    const rows = outcome.results.filter((row) => row.status === 'failed');
    const lines = rows.map((row) => `${row.pickedName.normalize('NFC')}: ${t(`drop.failureReasons.${copyFailureWord(row.reason)}`)}`);
    toast.show(t('sources.failed', { count: failed }), 'error', undefined, { offer: COPY_FAILURE, description: named(lines) });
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
