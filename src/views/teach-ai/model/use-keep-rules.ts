import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { handRefusalOf } from '@/shared/lib/organization/hand-write-failure';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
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
      const isOver = handRefusalOf(error)?.code === 'changed-since';
      if (isOver) forget();
      toast.show(t(isOver ? 'undo.changedSince' : 'undo.failed'), 'error', undefined, { description: knownFailure(error) });
      settleFocus();
      return isOver;
    }
    forget();
    toast.show(t('undo.done'), 'success');
    settleFocus();
    return true;
  }), [folder, knownFailure, lastKey, settleFocus, t, toast]);

  /** Whether it was kept; the words stay in their field when it was not. */
  const keep = useCallback(async (workId: string, said: ToKeep, decidedBy: string): Promise<boolean> => {
    try {
      const write = await folder.keep(workId, said, decidedBy);
      if (write) {
        keepLastWrite(lastKey, write);
        toast.show(t(said.kind === 'sentence' ? 'undo.keptJob' : 'undo.kept'), 'success', { label: t('undo.press'), onClick: () => void undo(write) }, { offer: lastKey });
      }
      return true;
    } catch (error) {
      toast.show(t('keepFailed'), 'error', undefined, { description: knownFailure(error) });
      return false;
    }
  }, [folder, knownFailure, lastKey, t, toast, undo]);

  const letGo = useCallback(() => {
    keepLastWrite(lastKey, null);
    toast.dismiss(lastKey);
    settleFocus();
  }, [lastKey, settleFocus, toast]);

  return { keep, undo, letGo, last };
}

export type KeepRules = ReturnType<typeof useKeepRules>;
