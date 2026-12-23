import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';

import { Button, Dialog, DialogFooter } from '@/shared/ui';

/** Asks before an automation's file is removed; mounted only while it asks. */
export function RemoveAutomationDialog({ title, path, onRemove, onClose }: {
  title: string;
  path: string;
  /** Rejects when nothing was removed. */
  onRemove: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations('automations.organization');
  const titleId = useId();
  const [removing, setRemoving] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = async () => {
    setRemoving(true);
    setFailed(false);
    try {
      await onRemove();
      onClose();
    } catch {
      setFailed(true);
      setRemoving(false);
    }
  };
  return (
    // While the file is being removed the question stays, so a refusal is always said.
    <Dialog open onClose={() => { if (!removing) onClose(); }} role="alertdialog" labelledBy={titleId} testId="automation-remove-dialog" initialFocus="first">
      <h2 id={titleId} className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('removeTitle', { title })}</h2>
      <p className="mb-4 mt-2 text-body leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{t('removeBody', { path })}</p>
      {failed ? <p role="alert" data-testid="automation-remove-failed" className="mt-3 text-label leading-label text-[color:var(--color-danger-text)]">{t('removeFailed')}</p> : null}
      <DialogFooter>
        <Button variant="ghost" size="sm" disabled={removing} onClick={onClose} data-testid="automation-remove-cancel">{t('cancel')}</Button>
        <Button variant="danger" size="sm" disabled={removing} onClick={() => void confirm()} data-confirm-step data-testid="automation-remove-confirm">{t('remove')}</Button>
      </DialogFooter>
    </Dialog>
  );
}
