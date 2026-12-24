import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { handRefusalOf, isFileChanged } from '@/shared/lib/organization/hand-write-failure';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { organizationErrorCode } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';

import type { KeptWrite, TeachFolder, ToKeep } from './teach-folder';

/** The press that opens the rules of the job on screen. */
export const RULES_PRESS_ID = 'teach-rules-press';

/**
 * Keeping what a person said and taking the last of it back, each saying what became of it: a kept
 * rule offers its Undo in a toast and on the rules' own line, one of which taken takes the other away.
 */
export function useKeepRules(folder: TeachFolder) {
  const t = useTranslations('teachAi');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const lastKey = `${folder.rootPath}:teach-last-write`;
  const last = useLastWrite<KeptWrite>(lastKey);

  const intent = useFocusIntent();
  /** The line or the toast that held the focus is gone: it goes to the rules' own press, unless a question took it. */
  const settleFocus = useCallback(() => intent.step(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('[inert]')) document.getElementById(RULES_PRESS_ID)?.focus({ preventScroll: true });
    return true;
  }), [intent]);

  const undo = useCallback((write: KeptWrite) => undoOnce(write.receipt, async () => {
    toast.dismiss(lastKey);
    const forget = () => {
      if (lastWriteKept<KeptWrite>(lastKey) === write) keepLastWrite(lastKey, null);
    };
    try {
      // Words typed on the file elsewhere and not yet saved would go with it.
      if (write.receipt.created.some(({ path }) => editorHoldsText(folder.rootPath, path))) throw new Error('unsaved-words');
      await folder.undo(write);
    } catch (error) {
      const isOver = handRefusalOf(error)?.code === 'changed-since' || isFileChanged(error);
      if (isOver) forget();
      toast.show(t(isOver ? 'undo.changedSince' : 'undo.failed'), 'error', undefined, isOver ? undefined : { description: knownFailure(error) });
      settleFocus();
      return isOver;
    }
    forget();
    toast.show(t('undo.done'), 'success');
    settleFocus();
    return true;
  }), [folder, knownFailure, lastKey, settleFocus, t, toast]);

  const whyNot = useCallback((key: 'keepFailed' | 'saveFailed', error: unknown) => {
    // "Kept", said of an earlier press, may not stand beside it. That one's Undo stays on its row.
    toast.dismiss(lastKey);
    // A file that is no text is one more that cannot be read.
    const reason = knownFailure(organizationErrorCode(error) === 'organization-not-utf8' ? 'organization-job-not-readable' : error);
    return t(key, { reason: reason ?? '' }).trim();
  }, [knownFailure, lastKey, t, toast]);

  /** `null` once it was kept, else why not: the words stay in their field, and that is said beside them. */
  const keep = useCallback(async (workId: string, said: ToKeep, decidedBy: string): Promise<string | null> => {
    try {
      const write = await folder.keep(workId, said, decidedBy);
      if (write) {
        keepLastWrite(lastKey, write);
        toast.show(t(said.kind === 'sentence' ? 'undo.keptJob' : 'undo.kept'), 'success', { label: t('undo.press'), onClick: () => void undo(write), undoes: true }, { offer: lastKey });
      }
      // The press that kept a whole job goes with it.
      if (said.kind === 'sentence') settleFocus();
      return null;
    } catch (error) {
      return whyNot(said.kind === 'sentence' ? 'saveFailed' : 'keepFailed', error);
    }
  }, [folder, lastKey, settleFocus, t, toast, undo, whyNot]);

  /** Writes the file of a job whose file went; `null` once it stands, else why not. */
  const writeAgain = useCallback(async (workId: string): Promise<string | null> => {
    try {
      await folder.writeAgain(workId);
      // The last keep went into the file that is gone.
      if (lastWriteKept<KeptWrite>(lastKey)?.workId === workId) {
        keepLastWrite(lastKey, null);
        toast.dismiss(lastKey);
      }
      settleFocus();
      return null;
    } catch (error) {
      return whyNot('saveFailed', error);
    }
  }, [folder, lastKey, settleFocus, toast, whyNot]);

  const letGo = useCallback(() => {
    keepLastWrite(lastKey, null);
    toast.dismiss(lastKey);
    settleFocus();
  }, [lastKey, settleFocus, toast]);

  return { keep, writeAgain, undo, letGo, last };
}

export type KeepRules = ReturnType<typeof useKeepRules>;
