import { useCallback, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { copyIntoSources, takeBack, useLocalVaultActions, useLocalVaultState, type WrittenFile } from '@/entities/vault-session';
import { projectRootForVault } from '@/features/agent-talk';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { FolderShape } from '@/shared/lib/open-vault/open-vault-protocol';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';
import { ORGANIZATION_TEMPLATE_PATH, organizationTemplateFor } from '@/shared/lib/vault-folder/organization-template';
import { useToast } from '@/shared/ui';

/** What first run's "customer organization" choice starts a new folder with. */
export const ORGANIZATION_SHAPE: StarterShape = { map: false, wiki: false, organization: true };

/**
 * Whether the map's first card asks if this folder is an organization's: only a folder that is
 * none of the three yet, so a codebase, a wiki or an organization folder never sees the question.
 */
export function offersOrganization(shape: FolderShape): boolean {
  return !shape.map && !shape.wiki && !shape.organization;
}

/**
 * Turns the open folder into an organization folder: its documents are copied into `sources/`, as
 * adding them there would, and the originals stay; then the starter writer adds the shape file.
 * Organization opens and a toast says what was copied, with an Undo that takes back only what this
 * press wrote and nobody changed since.
 */
export function useOrganizationOffer(shape: FolderShape | null, folderPath: string | null) {
  const { handle, isOrganizationChosen, manifest } = useLocalVaultState('handle', 'isOrganizationChosen', 'manifest');
  const { markSelfWrite, refresh, scaffoldOntology } = useLocalVaultActions();
  const locale = useLocale();
  const t = useTranslations('mapStart');
  const tTurned = useTranslations('organization.turned');
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const navigate = useNavigate({ from: '/$locale' });
  const [busy, setBusy] = useState(false);

  const undo = useCallback(async (root: FileSystemDirectoryHandle, written: readonly WrittenFile[]) => {
    try {
      // The map first: the folder is about to have no Organization to stand on.
      await navigate(DESTINATION_ADDRESS.map);
      const kept = await takeBack(root, written);
      await refresh();
      toast.show(kept.length > 0 ? tTurned('undoneKept', { count: kept.length }) : tTurned('undone'), kept.length > 0 ? 'warning' : 'success');
    } catch (error) {
      toast.show(failureSentence(error, tTurned('undoFailed')).sentence, 'error');
    }
  }, [failureSentence, navigate, refresh, tTurned, toast]);

  const turnIntoOrganization = useCallback(async () => {
    if (!handle) return;
    setBusy(true);
    try {
      const { made, unread } = await copyIntoSources(
        handle,
        (manifest?.docs ?? []).map((doc) => `${doc.slug}.md`),
        (path) => markSelfWrite(path.slice(0, -'.md'.length)),
      );
      const written = [...made, { path: ORGANIZATION_TEMPLATE_PATH, text: organizationTemplateFor(locale) }];
      try {
        await scaffoldOntology(locale, ORGANIZATION_SHAPE);
      } catch (error) {
        await takeBack(handle, written);
        throw error;
      }
      await navigate(DESTINATION_ADDRESS.organization);
      toast.show(
        tTurned('done', { count: made.length }),
        'success',
        { label: tTurned('undo'), onClick: () => void undo(handle, written), undoes: true },
        unread.length > 0 ? { description: tTurned('unread', { count: unread.length }) } : undefined,
      );
    } catch (error) {
      toast.show(failureSentence(error, t('organizationFailed')).sentence, 'error');
    } finally {
      setBusy(false);
    }
  }, [failureSentence, handle, locale, manifest, markSelfWrite, navigate, scaffoldOntology, t, tTurned, toast, undo]);
  // A map inside a code project was made from the code door, so what it holds is already answered.
  if (!shape || !offersOrganization(shape) || (folderPath && projectRootForVault(folderPath))) return null;
  return { turnIntoOrganization, busy, isChosen: isOrganizationChosen };
}
