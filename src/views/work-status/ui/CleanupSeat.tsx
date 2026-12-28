import { closeCleanupDialog, confirmCleanup, hideCleanup, putBackRemoved, useCleanup } from '../model/cleanup-run';
import { CleanupDialog, type CleanupDialogActions } from './CleanupDialog';

const ACTIONS: CleanupDialogActions = { onConfirm: confirmCleanup, onHide: hideCleanup, onPutBack: putBackRemoved, onClose: closeCleanupDialog };

/** The cleanup of merged worktrees, which Worktrees starts, and this computer once no build output is left to clear. */
export function CleanupSeat() {
  const cleanup = useCleanup();
  return cleanup.phase === 'idle' ? null : <CleanupDialog state={cleanup} actions={ACTIONS} />;
}
