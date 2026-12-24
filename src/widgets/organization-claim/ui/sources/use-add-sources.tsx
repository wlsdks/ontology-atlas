import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultActions } from '@/entities/vault-session';
import { LargeCopyConfirm, reportAddSourcesFailure } from '@/features/library';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { saveNoteSource } from '@/shared/lib/organization/note-source';
import { revealTauriSourcesFolder } from '@/shared/lib/vault-folder/native-vault/tauri-library-sources';
import { createTauriVaultTextFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { useToast } from '@/shared/ui';

import { useOrganizationSources } from '../../model/use-organization-sources';
import { SourceQuoteDialog } from '../SourceQuoteDialog';
import { AddSourcesDialog } from './AddSourcesDialog';

/**
 * Adding sources from any screen of an organization folder: one dialog adds a note or files, closes
 * once something went in and returns focus to its opener. A note opens to be read from its notice;
 * files are taken back from theirs. `dialogs` is drawn once by the screen.
 */
export function useAddSources({ rootPath, readNow, drops, cited }: {
  rootPath: string | null;
  /** Reads the folder again once something went in. */
  readNow: () => Promise<unknown>;
  /** Whether a drop anywhere on the window is taken here too. */
  drops: boolean;
  /** The sources a claim rests on now. */
  cited: ReadonlySet<string>;
}) {
  const t = useTranslations('organization');
  const tLibrary = useTranslations('library');
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const [adding, setAdding] = useState(false);
  const [reading, setReading] = useState<{ rootPath: string | null; path: string; open: boolean } | null>(null);
  const openAdding = useCallback(() => setAdding(true), []);
  const closeAdding = useCallback(() => setAdding(false), []);
  const openSource = useCallback((path: string) => setReading({ rootPath, path, open: true }), [rootPath]);
  const closeTaken = useCallback((paths: readonly string[]) => {
    setReading((current) => (current && paths.includes(current.path) ? null : current));
  }, []);
  const sources = useOrganizationSources(rootPath, readNow, { onAdded: closeAdding, onTaking: closeTaken, drops, cited });

  /*
   * A note is a source like a file: written once under `sources/notes/`, never over another. The
   * toast is the add flow's own, so the folder's change toasts do not announce it a second time.
   */
  const saveNote = async (date: string, text: string): Promise<boolean> => {
    if (!rootPath) return false;
    const tried: string[] = [];
    try {
      const path = await saveNoteSource((relativePath, content) => {
        const slug = relativePath.replace(/\.md$/u, '');
        tried.push(slug);
        markSelfWrite(slug);
        return createTauriVaultTextFile(rootPath, relativePath, content);
      }, date, text);
      for (const slug of tried.slice(0, -1)) unmarkSelfWrite(slug);
      toast.show(tLibrary('sources.added', { count: 1 }), 'success', { label: t('start.openSource'), onClick: () => openSource(path) });
      await readNow();
      return true;
    } catch (error) {
      for (const slug of tried) unmarkSelfWrite(slug);
      reportAddSourcesFailure(error, { t: tLibrary, toast });
      return false;
    }
  };
  // The folder's own sources folder: the Wiki's Sources tab speaks of wiki pages this folder never has.
  const openSourcesFolder = rootPath
    ? () => void revealTauriSourcesFolder(rootPath).catch((error: unknown) => {
        toast.show(revealFailure(error), 'error');
      })
    : null;

  const dialogs = (
    <>
      <AddSourcesDialog open={adding} onClose={closeAdding} sources={sources} canAdd={rootPath !== null} onSaveNote={saveNote} onOpenSources={openSourcesFolder} />
      <LargeCopyConfirm request={sources.confirming} onConfirm={sources.confirmCopy} onCancel={sources.cancelCopy} t={tLibrary} />
      {reading && reading.rootPath === rootPath ? (
        <SourceQuoteDialog open={reading.open} onClose={() => setReading({ ...reading, open: false })} rootPath={rootPath} source={reading.path} quote="" />
      ) : null}
    </>
  );
  return { sources, openAdding, openSource, openSourcesFolder, dialogs };
}
