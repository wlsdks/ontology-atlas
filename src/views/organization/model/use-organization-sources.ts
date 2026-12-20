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
  type CopyRequest,
} from '@/features/library';
import type { NoteVaultPick } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { scanTauriNoteVault } from '@/shared/lib/vault-folder/native-vault/tauri-note-vault';
import { useToast } from '@/shared/ui';

let nextScanNumber = 1;

/**
 * The Wiki's two ways into `sources/` on this screen: Add files, and a drop anywhere on the window.
 * Both copy as the Wiki copies and say so in its words; the folder is then read again, so the stage
 * counts the sources waiting in place. `onAdded` hears that files went in, from either way.
 * A dropped note vault is read under note rules and asked about before anything is copied: this
 * screen has no folder ticks, so every new or changed note goes, under `sources/obsidian/<vault>/`.
 */
export function useOrganizationSources(rootPath: string | null, readNow: () => Promise<unknown>, onAdded?: () => void) {
  const tLibrary = useTranslations('library');
  const tNoteVault = useTranslations('libraryImport.noteVault');
  const toast = useToast();
  const scope = useVaultIdentityScope();
  const { state: addFeedback, begin } = useSourceImportFeedback(rootPath);
  const [adding, setAdding] = useState(false);
  const copying = useSourceCopy(scope)?.phase === 'copying';
  const [confirming, setConfirming] = useState<CopyRequest | null>(null);

  const addFiles = useCallback(() => {
    if (!rootPath || adding) return;
    const progress = begin();
    setAdding(true);
    void addSources({ vaultRootPath: rootPath, dialogTitle: tLibrary('sources.addTooltip'), onImportStart: progress.importing })
      .then(async (outcome) => {
        if (!outcome.cancelled) {
          reportAddedSources(outcome, { t: tLibrary, toast });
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
  }, [adding, begin, onAdded, readNow, rootPath, tLibrary, toast]);

  const startCopy = useCallback((request: CopyRequest) => {
    void startSourceCopy(scope, request.plan).then(async (job) => {
      if (!job) return;
      reportCopiedSources(job, { t: tLibrary, toast });
      onAdded?.();
      await readNow();
    });
  }, [onAdded, readNow, scope, tLibrary, toast]);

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
    if (!rootPath) return;
    void scanTauriNoteVault(rootPath, vault.vaultKey, `note-vault-scan-${Date.now()}-${nextScanNumber++}`, () => undefined).then(
      (scan) => {
        if (!scan) return;
        if (scan.state !== 'ready') {
          toast.show(tNoteVault(scan.state, { vault: scan.vault }), 'info');
          return;
        }
        const files = scan.rows.flatMap((row) => row.files.filter((file) => file.change !== 'same'));
        if (files.length === 0) {
          toast.show(tNoteVault('bringChanges', { count: 0 }), 'info');
          return;
        }
        dismissSourceCopy(scope);
        setConfirming(requestFromNoteVault(rootPath, scan, files));
      },
      () => toast.show(tNoteVault('scanFailed'), 'error'),
    );
  }, [adding, copying, rootPath, scope, tLibrary, tNoteVault, toast]);
  const { over } = useSourceDrop({ nativeRootPath: rootPath, onRequest: copyDropped, onNoteVault: noteVaultDropped });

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
  };
}
