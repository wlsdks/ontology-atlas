import { useEffect, useId } from 'react';
import { useTranslations } from 'use-intl';

import { BuildFromCodeConfirmDialog, type ProjectVaultLocation } from '@/features/first-run-starter';
import { CloseButton } from '@/shared/ui/controls/close-button';
import { Dialog } from '@/shared/ui/surfaces/dialog';
import { useToast } from '@/shared/ui/toast/toast';

import { useNewFolder } from '../model/use-new-folder';
import { NewFolderSteps } from './NewFolderSteps';

/**
 * The New steps in one dialog, opened from the folder switcher while a folder is open. A
 * press that writes closes it first, and the code question replaces it, so the two never stack;
 * the creation hooks live here, outside the dialog, so their outcome still arrives after it closed.
 */
export function NewFolderDialog({
  open,
  onClose,
  onCodeCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCodeCreated?: (location: ProjectVaultLocation) => void;
}) {
  const t = useTranslations('vaultSwitch.new');
  const flow = useNewFolder({ onCodeCreated });
  const headingId = useId();
  const showToast = useToast().show;
  /* The dialog is closed by the time a failure arrives, so it is said in a toast. */
  const failureSentence = flow.failure?.sentence ?? null;
  useEffect(() => {
    if (failureSentence !== null) showToast(failureSentence, 'error');
  }, [failureSentence, showToast]);

  /* The code question takes the dialog's place; a cancelled system window leaves the dialog standing. */
  const asking = flow.codeProject.location !== null;
  useEffect(() => {
    if (open && asking) onClose();
  }, [open, asking, onClose]);

  return (
    <>
      <Dialog open={open && !asking} onClose={onClose} labelledBy={headingId} size="md" initialFocus="container" testId="new-folder-dialog">
        <NewFolderSteps
          flow={flow}
          onCommit={onClose}
          headingLevel={2}
          headingId={headingId}
          focusOnEnter={false}
          headerEnd={<CloseButton label={t('close')} onClick={onClose} className="-mt-1 -mr-1 flex-none" />}
        />
      </Dialog>
      <BuildFromCodeConfirmDialog build={flow.codeProject} offerOpenAsIs agent={flow.codeAgent} />
    </>
  );
}
