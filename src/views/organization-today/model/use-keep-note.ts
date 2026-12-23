import { useCallback, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { useLocalVaultActions } from '@/entities/vault-session';
import { saveNoteSource } from '@/shared/lib/organization/note-source';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { createTauriVaultTextFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { useToast } from '@/shared/ui';

const noteSlug = (path: string) => path.replace(/\.md$/u, '');

/**
 * Keeps a typed sentence as a dated note through the folder's one typed-note path
 * (`sources/notes/<today>-<n>.md`, create-only), as Add sources does; it starts no agent and sends
 * nothing. The note is marked as the app's own write, so the folder's change toasts stay quiet, and
 * a toast says that the next read of new sources takes it in, with its file and Undo. Undo takes the note back only while it still holds exactly
 * what was typed: a note an agent or the person changed since, saved or still in the editor, is left alone and the toast says so.
 * Answers whether the note was kept.
 */
export function useKeepNote({ rootPath, removeFile, onChanged }: {
  rootPath: string | null;
  /** Removes one file of the folder (its relative path) while it still holds `written`; throws `ChangedOnDiskError` otherwise. */
  removeFile: ((path: string, written: string) => Promise<void>) | null;
  onChanged: () => void;
}) {
  const t = useTranslations('organization.today.field');
  const organization = useTranslations('organization');
  const toast = useToast();
  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const lastToastRef = useRef<string | null>(null);

  const undo = useCallback(async (path: string, text: string) => {
    if (!rootPath || !removeFile) return;
    if (editorHoldsText(rootPath, path)) {
      toast.show(t('undoRefused'), 'warning');
      return;
    }
    markSelfWrite(noteSlug(path));
    try {
      await removeFile(path, text);
    } catch (error) {
      unmarkSelfWrite(noteSlug(path));
      if (error instanceof ChangedOnDiskError) {
        toast.show(t('undoRefused'), 'warning');
        return;
      }
      toast.show(t('failed', { reason: error instanceof Error ? error.message : String(error) }), 'error');
      return;
    }
    toast.show(t('undone'), 'success');
    onChanged();
  }, [markSelfWrite, onChanged, removeFile, rootPath, t, toast, unmarkSelfWrite]);

  return useCallback(async (text: string): Promise<boolean> => {
    if (!rootPath) return false;
    const tried: string[] = [];
    try {
      const path = await saveNoteSource((relativePath, content) => {
        tried.push(noteSlug(relativePath));
        markSelfWrite(noteSlug(relativePath));
        return createTauriVaultTextFile(rootPath, relativePath, content);
      }, todayStamp(), text);
      for (const slug of tried.slice(0, -1)) unmarkSelfWrite(slug);
      const shown = toast.show(t('kept', { read: organization('readSources'), file: path.split('/').pop() ?? path }), 'success', { label: t('undo'), onClick: () => void undo(path, text) });
      if (lastToastRef.current !== null && lastToastRef.current !== shown) toast.dismiss(lastToastRef.current);
      lastToastRef.current = shown;
      onChanged();
      return true;
    } catch (error) {
      for (const slug of tried) unmarkSelfWrite(slug);
      toast.show(t('failed', { reason: error instanceof Error ? error.message : String(error) }), 'error');
      return false;
    }
  }, [markSelfWrite, onChanged, organization, rootPath, t, toast, undo, unmarkSelfWrite]);
}
