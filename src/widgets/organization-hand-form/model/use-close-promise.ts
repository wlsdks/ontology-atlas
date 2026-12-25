import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { withOneRetry } from '@/shared/lib/organization/hand-write-failure';
import { undoOnce } from '@/shared/lib/organization/last-hand-write';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import {
  nativeOrganizationAddRelation,
  nativeOrganizationUndoHandWrite,
  type HandBasis,
  type HandReceipt,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';

import { readEndingRefusal, type EndingRefusal, type OpenPromise, type PromiseChange, type PromiseOutcome } from './promise-ending';

export interface PromiseEnding {
  outcome: PromiseOutcome;
  basis: HandBasis;
  by: string | null;
  when: string;
  sentence: string;
}

/**
 * Records how a promise ended, with Undo in a toast that names it. The folder's change toasts stay
 * quiet about both writes, and the page reads again after each, and after a refusal that says the
 * folder is no longer what it showed. Answers `null` once written, or the refusal for the form.
 */
export function useClosePromise(rootPath: string, onChanged: (change: PromiseChange) => Promise<unknown>) {
  const t = useTranslations('organization');
  const toast = useToast();
  const knownFailure = useKnownFailure();

  const undo = useCallback((receipt: HandReceipt, offer: string) => undoOnce(receipt, async () => {
    // Words the editor holds for the note can still be saved or let go, so this Undo can be tried again.
    if (receipt.created.some(({ path }) => editorHoldsText(rootPath, path))) {
      toast.show(t('map.hand.refusal.changedSince'), 'error');
      return false;
    }
    toast.dismiss(offer);
    try {
      await withinAppWriteWindow(rootPath, () => nativeOrganizationUndoHandWrite(rootPath, receipt));
    } catch (error) {
      const refusal = readEndingRefusal(error, { undo: true });
      const reason = refusal.code ? knownFailure(error) : undefined;
      if (refusal.code) reportWebviewError('error', error);
      toast.show(t(refusal.key as 'map.hand.refusal.general'), 'error', undefined, reason ? { description: reason } : undefined);
      return true;
    }
    await onChanged('reopened');
    toast.show(t('map.hand.undone'), 'success');
    return true;
  }), [knownFailure, onChanged, rootPath, t, toast]);

  return useCallback(async (promise: OpenPromise, ending: PromiseEnding): Promise<EndingRefusal | null> => {
    const { outcome, ...known } = ending;
    let closed: Awaited<ReturnType<typeof nativeOrganizationAddRelation>>;
    try {
      closed = await withinAppWriteWindow(rootPath, () => withOneRetry(() =>
        nativeOrganizationAddRelation(rootPath, { from: promise.slug, says: 'state', to: outcome, ...known, today: todayStamp() })));
      if (!closed) throw new Error('organization-outside-the-app');
    } catch (error) {
      const refusal = readEndingRefusal(error);
      if (refusal.isAlreadyClosed) await onChanged('closed');
      return refusal;
    }
    const { receipt } = closed;
    await onChanged('closed');
    const offer = `${rootPath}:closed-promise:${promise.slug}`;
    toast.show(
      t(outcome === 'done' ? 'promise.recordedDone' : 'promise.recordedDropped', { title: promise.title }),
      'success',
      { label: t('undo'), onClick: () => void undo(receipt, offer), undoes: true },
      { offer },
    );
    return null;
  }, [onChanged, rootPath, t, toast, undo]);
}
