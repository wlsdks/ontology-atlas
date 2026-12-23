import { useCallback } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { fileAt, useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { addReadyMadeAutomation } from '@/shared/lib/automations/tauri-automations';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { versionOf } from '@/shared/lib/vault-folder/checked-save';
import { useToast } from '@/shared/ui';

interface AutomationFile {
  name: string;
  path: string;
}

const slugOf = (path: string) => path.replace(/\.md$/u, '');

/**
 * Adding a ready-made automation and removing one from the folder at `rootPath`. Each says what it
 * did with Undo, which acts only while the file still is what this wrote, or while none has taken
 * its place, and `reread` runs after every write. Both reject when nothing was written.
 */
export function useAutomationFiles(rootPath: string | null, reread: () => void) {
  const t = useTranslations('automations.organization');
  const locale = useLocale();
  const toast = useToast();
  const { handle } = useLocalVaultState('handle');
  const { createDoc, deleteDoc } = useLocalVaultActions();

  const textOf = useCallback(async (path: string): Promise<string> => {
    if (!handle) throw new Error('no-open-folder');
    const seen = await versionOf(await (await fileAt(handle, path)).getFile());
    if (!('text' in seen)) throw new Error(`${path} is not UTF-8 text`);
    return seen.text;
  }, [handle]);

  const offerUndo = useCallback((message: string, takeBack: () => Promise<void>) => {
    const undo = async () => {
      try {
        await takeBack();
      } catch {
        toast.show(t('undoFailed'), 'error');
        return;
      }
      reread();
      toast.show(t('undone'), 'success');
    };
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo() });
  }, [reread, t, toast]);

  const add = useCallback(async ({ name, path }: AutomationFile): Promise<void> => {
    if (!rootPath) throw new Error('no-open-folder');
    await withinAppWriteWindow(rootPath, () => addReadyMadeAutomation(rootPath, name, locale));
    reread();
    try {
      const text = await textOf(path);
      offerUndo(t('added', { path }), () => deleteDoc(slugOf(path), { expectedText: text }));
    } catch {
      // The file is there, so the add is told; only its Undo needs the text that could not be read.
      toast.show(t('added', { path }), 'success');
    }
  }, [deleteDoc, locale, offerUndo, reread, rootPath, t, textOf, toast]);

  const remove = useCallback(async ({ path }: AutomationFile): Promise<void> => {
    const text = await textOf(path);
    await deleteDoc(slugOf(path), { expectedText: text });
    reread();
    offerUndo(t('removed', { path }), () => createDoc(slugOf(path), text));
  }, [createDoc, deleteDoc, offerUndo, reread, t, textOf]);

  return { add, remove };
}
