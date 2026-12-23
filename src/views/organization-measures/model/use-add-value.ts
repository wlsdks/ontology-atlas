import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { useLocalVaultActions } from '@/entities/vault-session';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { withOneRetry } from '@/shared/lib/organization/hand-write-failure';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import {
  nativeOrganizationAddReading,
  nativeOrganizationSetTarget,
  nativeOrganizationUndoHandWrite,
  type HandReceipt,
  type OrganizationMeasures,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';

import { readTargetRefusal, type TargetRefusal } from './target-form';
import { readValueRefusal, type ValueRefusal } from './value-form';

/** The read log every hand write enters its note in. */
const READ_LOG_SLUG = 'organization/_log';

/** The last value this page added by hand in a folder: memory only, never stored. */
export interface LastValueWrite {
  rootPath: string;
  /** The note the value quotes, which names its reading across re-reads. */
  note: string;
  receipt: HandReceipt;
}

/** A value just written: its goal, the measure's name as the reading carries it, and its note. */
export interface AddedValue {
  goal: string;
  name: string;
  note: string;
}

const slugOfPath = (path: string) => path.replace(/\.md$/u, '');

/** Every file a receipt names, as the slugs the folder's change toasts know them by. */
function receiptSlugs(receipt: HandReceipt): string[] {
  return [...receipt.created, ...receipt.changed].map((file) => slugOfPath(file.path));
}

/** Names the page's Undo toast in a folder: a later write takes its place, and an Undo withdraws it. */
const offerOf = (rootPath: string) => `${rootPath}:measures-last-write`;

const outsideTheApp = () => ({ key: 'map.hand.refusal.general', field: 'general' as const, code: null });

/**
 * The Measures page's hand writes: a value, a target for a measure with none, and Undo of the last.
 * A target is written as a value is, and its Undo is the same. As on the Map, the files are
 * marked as the app's own so the folder's change toasts stay quiet (the goal and the read log
 * before the call, the note once Rust names it, every file of an Undo before it; a refusal takes
 * its marks back), the page re-reads, and a toast offers Undo; the last value stays undoable from
 * its reading until another write replaces it. The folder changing under a write is tried once
 * more before the person is told.
 */
export function useAddValue({
  rootPath,
  reread,
  onAdded,
}: {
  rootPath: string | null;
  reread: () => Promise<OrganizationMeasures | null>;
  /** Called once the page has re-read, with what it read, so the new value can be selected. */
  onAdded: (answer: OrganizationMeasures | null, added: AddedValue) => void;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const [last, setLast] = useState<LastValueWrite | null>(null);

  const undo = useCallback(async (receipt: HandReceipt) => {
    if (!rootPath) return;
    toast.dismiss(offerOf(rootPath));
    const marked = receiptSlugs(receipt);
    for (const slug of marked) markSelfWrite(slug);
    const forget = () => setLast((current) => (current?.receipt === receipt ? null : current));
    // Words the editor holds for the note can still be saved or let go.
    const waits = receipt.created.some(({ path }) => editorHoldsText(rootPath, path));
    try {
      if (waits) throw new Error('organization-hand-changed-since');
      await nativeOrganizationUndoHandWrite(rootPath, receipt);
    } catch (error) {
      // Refused, nothing was taken back: the marks go, and only a receipt that waits can be tried again.
      for (const slug of marked) unmarkSelfWrite(slug);
      if (!waits) forget();
      const refusal = readValueRefusal(error, { undo: true });
      // A toast has no Details: the system's own words are kept in the app log.
      const reason = refusal.code ? knownFailure(error) : undefined;
      if (refusal.code) reportWebviewError('error', error);
      toast.show(t(refusal.key as 'map.hand.refusal.general'), 'error', undefined, reason ? { description: reason } : undefined);
      return;
    }
    forget();
    await reread();
    toast.show(t('map.hand.undone'), 'success');
  }, [knownFailure, markSelfWrite, reread, rootPath, t, toast, unmarkSelfWrite]);

  // Only the last hand write is undoable: a new one takes the earlier toast, and its Undo, away.
  const offerUndo = useCallback((write: LastValueWrite, said: string) => {
    setLast(write);
    toast.show(said, 'success', { label: t('undo'), onClick: () => void undo(write.receipt) }, { offer: offerOf(write.rootPath) });
  }, [t, toast, undo]);

  /** Writes the value; `null` once written and shown, or the refusal for the form. */
  const addValue = useCallback(async (value: {
    goal: string;
    name: string;
    value: string;
    basis: 'said' | 'seen';
    by: string | null;
    when: string;
    sample: string | null;
    sentence: string;
  }): Promise<ValueRefusal | null> => {
    if (!rootPath) return outsideTheApp();
    const marked = [value.goal, READ_LOG_SLUG];
    for (const slug of marked) markSelfWrite(slug);
    const refused = (refusal: ValueRefusal) => {
      for (const slug of marked) unmarkSelfWrite(slug);
      return refusal;
    };
    let added: Awaited<ReturnType<typeof nativeOrganizationAddReading>>;
    try {
      added = await withOneRetry(() => nativeOrganizationAddReading(rootPath, { ...value, today: todayStamp() }));
    } catch (error) {
      return refused(readValueRefusal(error));
    }
    if (!added) return refused(outsideTheApp());
    for (const slug of [slugOfPath(added.note), ...receiptSlugs(added.receipt)]) markSelfWrite(slug);
    const answer = await reread();
    onAdded(answer, { goal: value.goal, name: added.name, note: added.note });
    offerUndo({ rootPath, note: added.note, receipt: added.receipt }, t('measures.addValue.added'));
    return null;
  }, [markSelfWrite, offerUndo, onAdded, reread, rootPath, t, unmarkSelfWrite]);

  /** Writes the target; `null` once written and shown, or the refusal for the form. */
  const setTarget = useCallback(async (target: {
    goal: string;
    name: string;
    bound: 'at_most' | 'at_least';
    value: string;
    judged: string | null;
    basis: 'said' | 'seen';
    by: string | null;
    sentence: string;
  }): Promise<TargetRefusal | null> => {
    if (!rootPath) return outsideTheApp();
    const marked = [target.goal, READ_LOG_SLUG];
    for (const slug of marked) markSelfWrite(slug);
    const refused = (refusal: TargetRefusal) => {
      for (const slug of marked) unmarkSelfWrite(slug);
      return refusal;
    };
    let set: Awaited<ReturnType<typeof nativeOrganizationSetTarget>>;
    try {
      set = await withOneRetry(() => nativeOrganizationSetTarget(rootPath, { ...target, today: todayStamp() }));
    } catch (error) {
      return refused(readTargetRefusal(error));
    }
    if (!set) return refused(outsideTheApp());
    for (const slug of [slugOfPath(set.note), ...receiptSlugs(set.receipt)]) markSelfWrite(slug);
    const answer = await reread();
    onAdded(answer, { goal: target.goal, name: set.name, note: set.note });
    offerUndo({ rootPath, note: set.note, receipt: set.receipt }, t('measures.setTarget.set'));
    return null;
  }, [markSelfWrite, offerUndo, onAdded, reread, rootPath, t, unmarkSelfWrite]);

  const shown = last && last.rootPath === rootPath ? last : null;
  return { addValue, setTarget, undo, last: shown };
}
