import { useCallback } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { isStillAsLeft, lookAtFile, textLookedAt, useLocalVaultActions, useLocalVaultState, type FileLook } from '@/entities/vault-session';
import { addReadyMadeAutomation } from '@/shared/lib/automations/tauri-automations';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { useToast } from '@/shared/ui';

interface AutomationFile {
  name: string;
  path: string;
}

/** The last file added or removed here, with the text its Undo needs. */
export interface AutomationWrite {
  kind: 'added' | 'removed';
  path: string;
  text: string;
}

const slugOf = (path: string) => path.replace(/\.md$/u, '');

/**
 * Adding a ready-made automation and removing one from the folder at `rootPath`. Each says what it
 * did with Undo, in a notice and on the page's line, one of which taken takes the other away. It acts only while the file still is what this wrote, or while none has taken
 * its place; `last` keeps that Undo after the toast is gone and the screen was left. `reread` runs
 * after every write. Both reject when nothing was written.
 */
export function useAutomationFiles(rootPath: string | null, reread: () => void) {
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  const toast = useToast();
  const { handle } = useLocalVaultState('handle');
  const { createDoc, deleteDoc } = useLocalVaultActions();

  const lastKey = rootPath && `${rootPath}:automations-last-write`;
  const last = useLastWrite<AutomationWrite>(lastKey);

  /** The file as it stands when its removal is asked about, so confirming removes only what stood then. */
  const lookAt = useCallback((path: string) => lookAtFile(handle, path), [handle]);

  const undo = useCallback((write: AutomationWrite) => undoOnce(write, async () => {
    if (lastKey) toast.dismiss(lastKey);
    const forget = () => {
      if (lastKey && lastWriteKept<AutomationWrite>(lastKey) === write) keepLastWrite(lastKey, null);
    };
    try {
      // Words typed on the file and not yet saved would go with it.
      if (write.kind === 'added' && rootPath && editorHoldsText(rootPath, write.path)) throw new Error('unsaved-words');
      if (write.kind === 'removed') await createDoc(slugOf(write.path), write.text);
      else await deleteDoc(slugOf(write.path), { expectedText: withoutByteOrderMark(write.text) });
    } catch {
      // The line goes only when no later try could succeed.
      const over = !(await isStillAsLeft(handle, write.path, write.kind === 'removed' ? null : write.text));
      if (over) forget();
      toast.show(t(over ? 'undoFailed' : 'undoRefused'), 'error');
      return over;
    }
    forget();
    reread();
    toast.show(t('undone'), 'success');
    return true;
  }), [createDoc, deleteDoc, handle, lastKey, reread, rootPath, t, toast]);

  const offerUndo = useCallback((write: AutomationWrite) => {
    if (lastKey) keepLastWrite(lastKey, write);
    toast.show(t(write.kind, { path: write.path }), 'success', { label: t('undo'), onClick: () => void undo(write) }, lastKey ? { offer: lastKey } : undefined);
  }, [lastKey, t, toast, undo]);

  const letGo = useCallback(() => {
    if (!lastKey) return;
    keepLastWrite(lastKey, null);
    toast.dismiss(lastKey);
  }, [lastKey, toast]);

  const add = useCallback(async ({ name, path }: AutomationFile): Promise<void> => {
    if (!rootPath) throw new Error('no-open-folder');
    await withinAppWriteWindow(rootPath, () => addReadyMadeAutomation(rootPath, name, locale), slugOf(path));
    reread();
    try {
      offerUndo({ kind: 'added', path, text: textLookedAt(await lookAt(path)) });
    } catch {
      // The file is there, so the add is told; only its Undo needs the text that could not be read.
      toast.show(t('added', { path }), 'success');
    }
  }, [locale, lookAt, offerUndo, reread, rootPath, t, toast]);

  /** Removes the file at `path`, only while it still holds `seen` (`lookAt`). */
  const remove = useCallback(async (path: string, seen: Promise<FileLook>): Promise<void> => {
    const text = textLookedAt(await seen);
    try {
      await deleteDoc(slugOf(path), { expectedText: withoutByteOrderMark(text) });
    } catch (error) {
      // The page shows what stands now before the removal is confirmed again.
      reread();
      throw error;
    }
    reread();
    offerUndo({ kind: 'removed', path, text });
  }, [deleteDoc, offerUndo, reread]);

  return { add, letGo, lookAt, remove, undo, last };
}
