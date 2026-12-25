import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { FILE_CHANGED, handRefusalOf, isFileChanged } from '@/shared/lib/organization/hand-write-failure';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';
import { organizationErrorCode } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';

import type { JobRemoval, JobRename, KeptWrite, SaidBy, TeachFolder, ToKeep } from './teach-folder';

/** The heading of the rules of the job on screen. */
export const RULES_HEADING_ID = 'teach-rules-heading';

/** The one place of the page's last change, a kept rule or a change of a job (`use-job-acts.ts`): a new one takes the Undo of the one before. */
export const lastWriteKey = (rootPath: string) => `${rootPath}:teach-last-write`;

/** For a change that took away what held the focus: it goes to the rules' heading, unless something else took it. */
export function useSettleFocus(): () => void {
  const intent = useFocusIntent();
  return useCallback(() => intent.step(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('[inert]')) document.getElementById(RULES_HEADING_ID)?.focus({ preventScroll: true });
    return true;
  }), [intent]);
}

/** Why something was not written, as `key` says it, in the reader's language. */
export function useWhyNot(): (key: 'keepFailed' | 'saveFailed' | 'remove.failed', error: unknown) => string {
  const t = useTranslations('teachAi');
  const knownFailure = useKnownFailure();
  return useCallback((key, error) => {
    // A file that is no text is one more that cannot be read.
    const reason = knownFailure(organizationErrorCode(error) === 'organization-not-utf8' ? 'organization-job-not-readable' : error instanceof ChangedOnDiskError ? FILE_CHANGED : error);
    return t(key, { reason: reason ?? '' }).trim();
  }, [knownFailure, t]);
}

/**
 * Keeping what a person said and taking the last of it back, each saying what became of it: a kept
 * rule offers its Undo in a toast and on the rule itself, one of which taken takes the other away.
 */
export function useKeepRules(folder: TeachFolder) {
  const t = useTranslations('teachAi');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const lastKey = lastWriteKey(folder.rootPath);
  const write = useLastWrite<KeptWrite | JobRename | JobRemoval>(lastKey);
  const last = write && 'receipt' in write ? write : null;
  const settleFocus = useSettleFocus();
  const saysWhyNot = useWhyNot();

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
    return saysWhyNot(key, error);
  }, [lastKey, saysWhyNot, toast]);

  /** `null` once it was kept, else why not: the words stay in their field, and that is said beside them. */
  const keep = useCallback(async (workId: string, said: ToKeep, by: SaidBy): Promise<string | null> => {
    try {
      const write = await folder.keep(workId, said, by);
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

  return { keep, writeAgain, undo, last };
}

export type KeepRules = ReturnType<typeof useKeepRules>;
