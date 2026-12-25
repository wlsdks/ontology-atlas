import { useCallback, useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { fileAt, isStillAsLeft, lookAtFile, textLookedAt, useLocalVaultActions, useLocalVaultState, VaultConflictError, type FileLook } from '@/entities/vault-session';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { replaceFile } from '@/shared/lib/vault-folder/checked-save';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { useToast } from '@/shared/ui';

import type { LinkedWork } from '@/shared/contract/organization';
import { slugOfJob } from './job-work';
import { hasFile, JobNameTaken, type FirstScreen, type JobLink, type JobRemoval, type JobRename, type TeachFolder } from './teach-folder';
import { lastWriteKey, useSettleFocus, useWhyNot } from './use-keep-rules';

/** The files of the open folder, each written or removed only while it still is what somebody read. */
export interface JobFiles {
  look: (path: string) => Promise<FileLook>;
  replace: (path: string, text: string, over: string) => Promise<void>;
  remove: (path: string, text: string) => Promise<void>;
  /** Makes the file again with exactly these bytes; refused when one is there. */
  restore: (path: string, text: string) => Promise<void>;
  /** Whether the file still is what a change left, `null` for none: only then can its Undo succeed. */
  isAsLeft: (path: string, left: string | null) => Promise<boolean>;
}

export function useJobFiles(rootPath: string): JobFiles {
  const { handle } = useLocalVaultState('handle');
  const { createDoc, deleteDoc } = useLocalVaultActions();
  return useMemo(() => ({
    look: (path) => lookAtFile(handle, path),
    replace: async (path, text, over) => {
      if (!handle) throw new Error('no-open-folder');
      const file = await fileAt(handle, path);
      // Marked as the app's own, or the folder's change notices announce the file as changed outside.
      await withinAppWriteWindow(rootPath, () => replaceFile(file, text, { text: over }));
    },
    remove: (path, text) => deleteDoc(slugOfJob(path), { expectedText: withoutByteOrderMark(text) }),
    restore: async (path, text) => void await createDoc(slugOfJob(path), text, { isRestore: true, isEdit: false }),
    isAsLeft: (path, left) => isStillAsLeft(handle, path, left),
  }), [createDoc, deleteDoc, handle, rootPath]);
}

/** A job removed, with the file it had. */
interface Removed extends JobRemoval {
  file: { path: string; text: string } | null;
}

/** Words on the first screen that a work took the place of: the screen as it stood. */
interface FirstReplaced {
  before: FirstScreen;
}

type JobChange = JobRename | JobLink | Removed | FirstReplaced;

const isRemoval = (change: JobChange): change is Removed => 'work' in change;

/**
 * Giving a job another name, saying which work it is, taking one away, and putting a work in place of typed words.
 * Each is undone from its notice and with Command+Z, and a removal also from the title bar, until the
 * next change on the page takes its place.
 */
export function useJobActs(folder: TeachFolder, files: JobFiles) {
  const t = useTranslations('teachAi');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const whyNot = useWhyNot();
  const settleFocus = useSettleFocus();
  const lastKey = lastWriteKey(folder.rootPath);
  const write = useLastWrite<JobChange | { receipt: unknown }>(lastKey);
  const last = write && !('receipt' in write) ? write : null;

  const letGo = useCallback(() => {
    toast.dismiss(lastKey);
    keepLastWrite(lastKey, null);
  }, [lastKey, toast]);

  /** Runs `write` unless the file already reads as wanted: Git or a sync client may have been first. */
  const putThere = useCallback(async (path: string, text: string, write: () => Promise<void>) => {
    const now = await files.look(path);
    if (!('text' in now) || now.text !== text) await write();
  }, [files]);

  /** Says `message` with an Undo, which `takeBack` runs. */
  const offer = useCallback((message: string, change: JobChange, takeBack: (change: JobChange) => Promise<void>) => {
    keepLastWrite(lastKey, change);
    toast.show(message, 'success', { label: t('undo.press'), onClick: () => void takeBack(change), undoes: true }, { offer: lastKey });
  }, [lastKey, t, toast]);

  const undo = useCallback(function undo(change: JobChange): Promise<void> {
    return undoOnce(change, async () => {
      toast.dismiss(lastKey);
      const forget = () => {
        if (lastWriteKept<object>(lastKey) === change) keepLastWrite(lastKey, null);
      };
      if ('before' in change) {
        forget();
        const typedSince = folder.putFirstBack(change.before);
        // Words typed over the work's come back the same way.
        if (typedSince) offer(t('undo.done'), { before: typedSince }, undo);
        else toast.show(t('undo.done'), 'success');
        return true;
      }
      try {
        if (isRemoval(change)) {
          if (change.file) await putThere(change.file.path, change.file.text, () => files.restore(change.file!.path, change.file!.text));
          await folder.putBack(change);
        } else {
          if (change.file) await putThere(change.file.path, change.file.before, () => files.replace(change.file!.path, change.file!.before, change.file!.after));
          if ('link' in change) folder.tie(change.workId, change.link.from);
          else folder.callIt(change.workId, change.from);
        }
      } catch (error) {
        const { file } = change;
        const isOver = file !== null && !(await files.isAsLeft(file.path, 'after' in file ? file.after : null));
        if (isOver) forget();
        toast.show(t(isOver ? 'undo.changedSince' : 'undo.failed'), 'error', undefined, isOver ? undefined : { description: knownFailure(error) });
        settleFocus();
        return isOver;
      }
      forget();
      toast.show(t('undo.done'), 'success');
      settleFocus();
      return true;
    });
  }, [files, folder, knownFailure, lastKey, offer, putThere, settleFocus, t, toast]);

  const offerUndo = useCallback((message: string, change: JobChange) => offer(message, change, undo), [offer, undo]);

  /** `null` once the job has the name, else why not. */
  const rename = useCallback(async (workId: string, name: string): Promise<string | null> => {
    try {
      const change = await folder.askRename(workId, name);
      if (!change) return null;
      if (change.file) await files.replace(change.file.path, change.file.after, change.file.before);
      folder.callIt(workId, change.to);
      offerUndo(t('undo.renamed'), change);
      return null;
    } catch (error) {
      return error instanceof JobNameTaken ? t('name.taken') : whyNot('saveFailed', error);
    }
  }, [files, folder, offerUndo, t, whyNot]);

  /** `null` once the job's file names `work`, or none; else why not. */
  const link = useCallback(async (workId: string, work: LinkedWork | null): Promise<string | null> => {
    try {
      const change = await folder.askLink(workId, work);
      if (!change) return null;
      await files.replace(change.file.path, change.file.after, change.file.before);
      folder.tie(workId, work);
      const job = folder.work(workId)?.name ?? '';
      offerUndo(work ? t('undo.linked', { job, work: work.title }) : t('undo.unlinked', { job }), change);
      return null;
    } catch (error) {
      return whyNot('saveFailed', error);
    }
  }, [files, folder, offerUndo, t, whyNot]);

  /** The work offered on the first screen takes the place of the words typed there. */
  const fillFirst = useCallback(() => {
    const before = folder.fillWithOffered();
    if (before?.offered) offerUndo(t('undo.replaced', { work: before.offered.title }), { before });
  }, [folder, offerUndo, t]);

  /** The job's file as it stands when its removal is asked about, so that a yes removes only that. */
  const lookAt = useCallback((workId: string): Promise<FileLook> | null => {
    const work = folder.work(workId);
    return work && hasFile(work) ? files.look(work.jobPath) : null;
  }, [files, folder]);

  /** `null` once the job is gone, else why not. `seen` is what `lookAt` answered as the question opened. */
  const remove = useCallback(async (workId: string, seen: Promise<FileLook> | null): Promise<string | null> => {
    try {
      await folder.settled(workId);
      const standing = folder.standing(workId);
      if (!standing) return null;
      // A merge meanwhile left a file nobody can read: it stays, and so does its job.
      if (standing.work.file === 'unreadable') return t('remove.changed');
      let file: Removed['file'] = null;
      if (hasFile(standing.work)) {
        const path = standing.work.jobPath;
        // Its file came after the question.
        if (seen === null) return t('remove.changed');
        // Words typed on the file elsewhere and not yet saved would go with it.
        if (editorHoldsText(folder.rootPath, path)) return t('remove.unsaved');
        file = { path, text: textLookedAt(await seen) };
        await files.remove(path, file.text);
      }
      // A list read meanwhile may have dropped the job with its file, yet its Undo is owed.
      offerUndo(t('undo.removed'), { ...(folder.takeOut(workId) ?? standing), file });
      return null;
    } catch (error) {
      // The page shows what stands now before the removal is asked for again.
      await folder.reread();
      return error instanceof VaultConflictError ? t('remove.changed') : whyNot('remove.failed', error);
    }
  }, [files, folder, offerUndo, t, whyNot]);

  return { rename, link, fillFirst, lookAt, remove, undo, letGo, last, isLastFill: last !== null && 'before' in last, removed: last && isRemoval(last) ? last.work.name : null };
}

export type JobActs = ReturnType<typeof useJobActs>;
