import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { handRefusalOf, isFileChanged, withOneRetry } from '@/shared/lib/organization/hand-write-failure';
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

  const undo = useCallback((receipt: HandReceipt, offer: string) => {
    const takeBack = (): Promise<void> => undoOnce(receipt, async () => {
      // The press took the notice away, so a refusal that can pass offers the Undo again.
      const again = { label: t('undo'), onClick: () => void takeBack(), undoes: true };
      if (receipt.created.some(({ path }) => editorHoldsText(rootPath, path))) {
        toast.show(t('promise.undoUnsaved'), 'warning', again, { offer });
        return false;
      }
      try {
        await withinAppWriteWindow(rootPath, () => withOneRetry(() => nativeOrganizationUndoHandWrite(rootPath, receipt)));
      } catch (error) {
        if (isFileChanged(error)) {
          toast.show(t('map.hand.refusal.fileChanged'), 'error', again, { offer });
          return false;
        }
        const code = handRefusalOf(error)?.code;
        const known = code === 'changed-since' ? 'changedSince' : code === 'half-written' ? 'halfWritten' : null;
        const reason = known ? undefined : knownFailure(error);
        if (!known) reportWebviewError('error', error);
        toast.show(t(`map.hand.refusal.${known ?? 'undoGeneral'}`), 'error', undefined, reason ? { description: reason } : undefined);
        return true;
      }
      await onChanged('reopened');
      toast.show(t('map.hand.undone'), 'success');
      return true;
    });
    return takeBack();
  }, [knownFailure, onChanged, rootPath, t, toast]);

  return useCallback(async (promise: OpenPromise, ending: PromiseEnding): Promise<EndingRefusal | null> => {
    const { outcome, ...known } = ending;
    const today = todayStamp();
    let closed: Awaited<ReturnType<typeof nativeOrganizationAddRelation>>;
    try {
      closed = await withinAppWriteWindow(rootPath, () => withOneRetry(() =>
        nativeOrganizationAddRelation(rootPath, { from: promise.slug, says: 'state', to: outcome, ...known, today })));
      if (!closed) throw new Error('organization-outside-the-app');
    } catch (error) {
      const refusal = readEndingRefusal(error, today);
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
