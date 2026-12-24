import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useVaultIdentityScope } from '@/entities/vault-session';
import {
  addSources,
  copyNeedsConfirm,
  dismissSourceCopy,
  reportAddedSources,
  reportAddSourcesFailure,
  reportCopiedSources,
  requestFromNoteVault,
  startSourceCopy,
  useSourceCopy,
  useSourceDrop,
  useSourceImportFeedback,
  useTakeBackImport,
  type CopyRequest,
} from '@/features/library';
import { useActiveTurn } from '@/features/work-run';
import type { NoteVaultFile, NoteVaultPick, NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { useToast } from '@/shared/ui';

interface OrganizationSourcesOptions {
  /** Hears that files went in, from either way. */
  onAdded?: () => void;
  /** Hears which copies are about to be taken back, before they go. */
  onTaking?: (paths: readonly string[]) => void;
  /** Whether a drop anywhere on the window is taken here too. */
  drops?: boolean;
  /** The sources a claim rests on now (`citedSources`). */
  cited: ReadonlySet<string>;
}

/**
 * The Wiki's two ways into `sources/` on this screen: Add files, and a drop anywhere on the window.
 * Both copy as the Wiki copies and say so in its words; the folder is then read again, so the stage
 * counts the sources waiting in place. The notice takes the last import back as the Wiki's does.
 * A dropped note vault opens the Library's note-vault confirm (`droppedNoteVault`): nothing is
 * copied until the person ticks its folders and presses Copy, and then only those notes go.
 */
export function useOrganizationSources(rootPath: string | null, readNow: () => Promise<unknown>, { onAdded, onTaking, drops = true, cited }: OrganizationSourcesOptions) {
  const tLibrary = useTranslations('library');
  const toast = useToast();
  const scope = useVaultIdentityScope();
  const { state: addFeedback, begin } = useSourceImportFeedback(rootPath);
  const [adding, setAdding] = useState(false);
  const copying = useSourceCopy(scope)?.phase === 'copying';
  const [confirming, setConfirming] = useState<CopyRequest | null>(null);
  // A vault dropped in one folder is never brought into the next one opened here.
  const [dropped, setDropped] = useState<{ rootPath: string; vault: NoteVaultPick } | null>(null);
  const droppedNoteVault = dropped && dropped.rootPath === rootPath ? dropped.vault : null;

  const agentTurn = useActiveTurn(scope);
  const { noticeUndo } = useTakeBackImport({
    rootPath, copyScope: scope, refresh: readNow, onTaking, t: tLibrary, toast,
    // A claim quotes its source, so from then on the copy is a source like any other.
    canTakeBack: (paths) => agentTurn === null && !paths.some((path) => cited.has(path.normalize('NFC'))),
  });

  const addFiles = useCallback(() => {
    if (!rootPath || adding) return;
    const progress = begin();
    setAdding(true);
    void addSources({ vaultRootPath: rootPath, dialogTitle: tLibrary('sources.addTooltip'), onImportStart: progress.importing })
      .then(async (outcome) => {
        if (!outcome.cancelled) {
          reportAddedSources(outcome, { t: tLibrary, toast }, { undo: outcome.importId === null ? undefined : noticeUndo(rootPath, outcome.importId) });
          onAdded?.();
          await readNow();
        }
        progress.finish(outcome);
      })
      .catch((error: unknown) => {
        progress.fail();
        reportAddSourcesFailure(error, { t: tLibrary, toast });
      })
      .finally(() => setAdding(false));
  }, [adding, begin, onAdded, noticeUndo, readNow, rootPath, tLibrary, toast]);

  const startCopy = useCallback((request: CopyRequest) => {
    void startSourceCopy(scope, request.plan).then(async (job) => {
      if (!job) return;
      reportCopiedSources(job, { t: tLibrary, toast }, noticeUndo(request.plan.rootPath, job.id));
      onAdded?.();
      await readNow();
    });
  }, [noticeUndo, onAdded, readNow, scope, tLibrary, toast]);

  const copyDropped = useCallback((request: CopyRequest) => {
    // One import per open folder: a second would race the first for free names.
    if (adding || copying) {
      toast.show(tLibrary('drop.busy'), 'info');
      return;
    }
    if (request.holdsOpenFolder.length > 0) {
      toast.show(tLibrary('drop.holdsOpenFolder', { names: request.holdsOpenFolder.map((name) => name.normalize('NFC')).join(', ') }), 'info');
    }
    if (request.files === 0 && request.plan.skipped.length === 0) return;
    dismissSourceCopy(scope);
    if (copyNeedsConfirm(request.files, request.totalBytes)) setConfirming(request);
    else startCopy(request);
  }, [adding, copying, scope, startCopy, tLibrary, toast]);
  const noteVaultDropped = useCallback((vault: NoteVaultPick) => {
    if (adding || copying) {
      toast.show(tLibrary('drop.busy'), 'info');
      return;
    }
    if (rootPath) setDropped({ rootPath, vault });
  }, [adding, copying, rootPath, tLibrary, toast]);
  const closeNoteVault = useCallback(() => setDropped(null), []);
  // The confirm was the question, so even a large bring starts without asking again.
  const copyNoteVault = useCallback((scan: NoteVaultScan, files: NoteVaultFile[]) => {
    if (!rootPath) return;
    dismissSourceCopy(scope);
    startCopy(requestFromNoteVault(rootPath, scan, files));
  }, [rootPath, scope, startCopy]);
  const { over } = useSourceDrop({ nativeRootPath: drops ? rootPath : null, onRequest: copyDropped, onNoteVault: noteVaultDropped });

  const cancelCopy = useCallback(() => setConfirming(null), []);
  const confirmCopy = useCallback(() => {
    if (confirming) startCopy(confirming);
    setConfirming(null);
  }, [confirming, startCopy]);

  return {
    addFiles,
    addFeedback,
    busy: adding || copying,
    over,
    scope,
    confirming,
    confirmCopy,
    cancelCopy,
    droppedNoteVault,
    closeNoteVault,
    copyNoteVault,
  };
}
