import { useCallback, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { editorHoldsText } from '@/entities/docs-vault';
import { fileAt, isStillAsLeft, lookAtFile, textLookedAt, useLocalVaultActions, useLocalVaultState, VaultConflictError, type FileLook } from '@/entities/vault-session';
import { withinAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';
import { keepLastWrite, lastWriteKept, undoOnce, useLastWrite } from '@/shared/lib/organization/last-hand-write';
import { rulingFailure } from '@/shared/lib/organization/ruling-failure';
import { replaceFile, versionOf } from '@/shared/lib/vault-folder/checked-save';
import { withOneRetry } from '@/shared/lib/organization/hand-write-failure';
import {
  nativeOrganizationAddDocument,
  nativeOrganizationAddRelation,
  nativeOrganizationAskRuleOut,
  nativeOrganizationRestore,
  nativeOrganizationRuleOut,
  nativeOrganizationUndoHandWrite,
  type HandBasis,
  type HandReceipt,
  type OrganizationRuling,
  type RuleOutAsk,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { readNoteText } from '@/shared/lib/vault-folder/native-vault/tauri-note-texts';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { withoutByteOrderMark } from '@/shared/lib/vault-folder/strict-utf8-text';
import { useToast } from '@/shared/ui';
import { ownSummary } from '@/widgets/organization-claim';
import type { OrganizationMapDocumentType } from '@/widgets/organization-map';

import { readHandRefusal, type HandRefusal } from './hand-refusal';
import { heldPositionsOf, holdPositions, todayStamp } from './use-organization-map-read';

/** The read log every relation write enters its note in. */
const READ_LOG_SLUG = 'organization/_log';

/** A description written by hand: the file's text before and after it, so Undo puts back exactly that. */
interface DescriptionReceipt {
  slug: string;
  before: string;
  after: string;
}

/** A document taken away by hand: its title, its text and the place it stood at, so Undo puts it back as it was. */
interface RemovalReceipt {
  removed: string;
  title: string;
  text: string;
  place: { slug: string; x: number; y: number } | null;
}

/** An answer ruled out by hand on the document `ruledOn`: the claims it marked, so Undo restores exactly those. */
interface RulingReceipt {
  ruledOn: string;
  ruling: OrganizationRuling;
}

/** One answer a document gives: the link's slug, or the literal. */
export interface AnswerRef {
  slug: string;
  says: string;
  answer: string;
}

/** The last hand write of this session in a folder: memory only, never stored. */
export interface LastHandWrite {
  /** The documents whose panels offer its Undo. */
  touched: ReadonlySet<string>;
  receipt: HandReceipt | DescriptionReceipt | RemovalReceipt | RulingReceipt;
}

const slugOfPath = (path: string) => path.replace(/\.md$/u, '');

/** Every file a receipt names, as the slugs the folder's change toasts know them by. */
function receiptSlugs(receipt: LastHandWrite['receipt']): string[] {
  if ('slug' in receipt) return [receipt.slug];
  if ('removed' in receipt) return [receipt.removed];
  if ('ruledOn' in receipt) return [receipt.ruledOn];
  return [...receipt.created, ...receipt.changed].map((file) => slugOfPath(file.path));
}

const outsideTheApp = (): HandRefusal => ({ sentence: 'general', field: 'general', code: null, taken: null });

/**
 * The map's hand writes: a document, its description, a relation, an answer ruled out, a document's
 * removal, and Undo of the last. Each write is marked as
 * the app's own so the folder's change toasts stay quiet, re-reads the map, and offers Undo in a
 * toast; the last one stays undoable from its documents' panels, also after the map was left, until
 * another write replaces it. A refusal comes back in plain words for the form to show; the folder changing under a
 * write is tried once more before it is, save for an answer ruled out.
 */
export function useHandWrites({ rootPath, reread }: { rootPath: string | null; reread: () => Promise<void> }) {
  const t = useTranslations('organization');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const { handle } = useLocalVaultState('handle');
  const { createDoc, deleteDoc, markSelfWrite, refresh, unmarkSelfWrite, updateFrontmatter } = useLocalVaultActions();
  const lastKey = rootPath && `${rootPath}:organization-map-last-write`;
  const last = useLastWrite<LastHandWrite>(lastKey);

  /** Whether a refused Undo of `receipt` can never succeed: its file is no longer what the write left. */
  const spent = useCallback(async (receipt: LastHandWrite['receipt'], error: unknown): Promise<boolean> => {
    if ('removed' in receipt) return !(await isStillAsLeft(handle, `${receipt.removed}.md`, null));
    if ('slug' in receipt) return !(await isStillAsLeft(handle, `${receipt.slug}.md`, receipt.after));
    // Words the editor holds for a file it made can still be saved or let go.
    if ('created' in receipt && rootPath && receipt.created.some(({ path }) => editorHoldsText(rootPath, path))) return false;
    const { sentence } = readHandRefusal(error, { undo: true });
    return sentence !== 'undoGeneral' && sentence !== 'fileChanged';
  }, [handle, rootPath]);

  const undo = useCallback((receipt: LastHandWrite['receipt']) => undoOnce(receipt, async () => {
    if (!rootPath || !lastKey) return false;
    toast.dismiss(lastKey);
    const marked = 'ruledOn' in receipt ? [] : receiptSlugs(receipt);
    for (const slug of marked) markSelfWrite(slug);
    const forget = () => {
      if (lastWriteKept<LastHandWrite>(lastKey)?.receipt === receipt) keepLastWrite(lastKey, null);
    };
    try {
      if ('removed' in receipt) {
        await createDoc(receipt.removed, receipt.text);
        if (receipt.place) holdPositions(rootPath, [...heldPositionsOf(rootPath).filter(({ slug }) => slug !== receipt.removed), receipt.place]);
      } else if ('ruledOn' in receipt) {
        await withinAppWriteWindow(rootPath, () => withOneRetry(() => nativeOrganizationRestore(rootPath, receipt.ruledOn, receipt.ruling)), receipt.ruledOn);
      } else if (!('slug' in receipt)) {
        if (receipt.created.some(({ path }) => editorHoldsText(rootPath, path))) throw new Error('organization-hand-changed-since');
        await nativeOrganizationUndoHandWrite(rootPath, receipt);
      }
      else if (handle) await replaceFile(await fileAt(handle, `${receipt.slug}.md`), receipt.before, { text: receipt.after });
    } catch (error) {
      // Refused, nothing was taken back: the marks go, or the ledger would swallow the next outside
      // change to these files. The line goes only when no later try could succeed.
      for (const slug of marked) unmarkSelfWrite(slug);
      const over = await spent(receipt, error);
      if (over) forget();
      const refusal = readHandRefusal(error, { undo: true });
      const words = t(`map.hand.refusal.${refusal.sentence}`);
      toast.show(words, 'error', undefined, refusal.code ? { description: knownFailure(error) ?? t('map.hand.codeLabel', { code: refusal.code }) } : undefined);
      return over;
    }
    forget();
    await reread();
    toast.show(t('map.hand.undone'), 'success');
    return true;
  }), [createDoc, handle, knownFailure, lastKey, markSelfWrite, reread, rootPath, spent, t, toast, unmarkSelfWrite]);

  // Only the last hand write is undoable: a new one takes the earlier toast, and its Undo, away.
  const offerUndo = useCallback((message: string, write: LastHandWrite) => {
    if (!lastKey) return;
    keepLastWrite(lastKey, write);
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(write.receipt) }, { offer: lastKey });
  }, [lastKey, t, toast, undo]);

  /** Writes a document of `type` titled `title`, held at `world`; its slug, or the refusal. */
  const addDocument = useCallback(async (type: OrganizationMapDocumentType, title: string, world: { x: number; y: number }): Promise<{ slug: string } | HandRefusal> => {
    if (!rootPath) return outsideTheApp();
    try {
      const added = await withOneRetry(() => nativeOrganizationAddDocument(rootPath, { type, title, today: todayStamp() }));
      if (!added) return outsideTheApp();
      for (const slug of [added.slug, ...receiptSlugs(added.receipt)]) markSelfWrite(slug);
      // Held before the read, so the layout keeps the new node where it was made and moves nothing.
      if (Number.isFinite(world.x) && Number.isFinite(world.y)) {
        holdPositions(rootPath, [...heldPositionsOf(rootPath).filter((position) => position.slug !== added.slug), { slug: added.slug, ...world }]);
      }
      await reread();
      offerUndo(t('map.hand.added', { title }), { touched: new Set([added.slug]), receipt: added.receipt });
      return { slug: added.slug };
    } catch (error) {
      return readHandRefusal(error);
    }
  }, [markSelfWrite, offerUndo, reread, rootPath, t]);

  /** States `from` `says` `to` as told or seen, in one sentence; `null` once written, or the refusal. */
  const addRelation = useCallback(async (relation: { from: string; says: string; to: string; basis: HandBasis; by: string | null; when: string; sentence: string }): Promise<HandRefusal | null> => {
    if (!rootPath) return outsideTheApp();
    const marked = [relation.from, READ_LOG_SLUG];
    for (const slug of marked) markSelfWrite(slug);
    // A refused write leaves its files as they were, so their marks go with it.
    const refused = (refusal: HandRefusal) => {
      for (const slug of marked) unmarkSelfWrite(slug);
      return refusal;
    };
    let added: Awaited<ReturnType<typeof nativeOrganizationAddRelation>>;
    try {
      added = await withOneRetry(() => nativeOrganizationAddRelation(rootPath, { ...relation, today: todayStamp() }));
    } catch (error) {
      return refused(readHandRefusal(error));
    }
    if (!added) return refused(outsideTheApp());
    for (const slug of [slugOfPath(added.note), ...receiptSlugs(added.receipt)]) markSelfWrite(slug);
    try {
      await reread();
      offerUndo(t('map.hand.relationAdded'), { touched: new Set([relation.from, relation.to]), receipt: added.receipt });
      return null;
    } catch (error) {
      return readHandRefusal(error);
    }
  }, [markSelfWrite, offerUndo, reread, rootPath, t, unmarkSelfWrite]);

  /**
   * Writes `text` as the document's description, its `summary` line and nothing else; an empty one
   * puts the title back, as a new document has. `shown` is the description the person saw: a file that
   * says another one keeps it. Throws after saying why, so the field keeps the words.
   */
  const describe = useCallback(async (slug: string, title: string, text: string, shown: string): Promise<void> => {
    if (!rootPath || !handle) return;
    const path = `${slug}.md`;
    try {
      // A document made a moment ago may not be in the open folder's list yet.
      await refresh();
      const file = await (await fileAt(handle, path)).getFile();
      const before = await versionOf(file);
      if (!('text' in before)) throw new Error(`${path} is not UTF-8 text`);
      const { summary } = (await readNoteText(before.text)).frontmatter;
      if ((ownSummary({ title, summary: typeof summary === 'string' ? summary : '' }) ?? '') !== shown) {
        await reread();
        throw new VaultConflictError(slug, Number.NaN, file.lastModified);
      }
      const after = await updateFrontmatter(slug, { summary: text.replace(/\s+/gu, ' ').trim() || title }, { expectedMtime: file.lastModified });
      await reread();
      if (after === false) return;
      offerUndo(t('map.hand.description.saved'), { touched: new Set([slug]), receipt: { slug, before: before.text, after } });
    } catch (error) {
      toast.show(t('map.hand.description.failed'), 'error', undefined, { description: knownFailure(error) ?? t('map.hand.mayHaveChanged') });
      throw error;
    }
  }, [handle, knownFailure, offerUndo, refresh, reread, rootPath, t, toast, updateFrontmatter]);

  /** The document's file as it stands when its removal is asked about, so confirming removes only what stood then. */
  const lookAt = useCallback((slug: string) => lookAtFile(handle, `${slug}.md`), [handle]);

  /** Removes the document's file, only while it still holds `seen` (`lookAt`). Throws after saying why. */
  const remove = useCallback(async (slug: string, title: string, seen: Promise<FileLook>): Promise<void> => {
    if (!rootPath || !handle) return;
    try {
      const text = textLookedAt(await seen);
      const place = heldPositionsOf(rootPath).find((position) => position.slug === slug) ?? null;
      await deleteDoc(slug, { expectedText: withoutByteOrderMark(text) });
      await reread();
      offerUndo(t('map.hand.remove.done', { title }), { touched: new Set(), receipt: { removed: slug, title, text, place } });
    } catch (error) {
      toast.show(t('map.hand.remove.failed'), 'error', undefined, { description: knownFailure(error) ?? t('map.hand.mayHaveChanged') });
      // The panel shows what stands now before the removal is confirmed again.
      await reread();
      throw error;
    }
  }, [deleteDoc, handle, knownFailure, offerUndo, reread, rootPath, t, toast]);

  /** Reads the folder again and says why an answer was not ruled out, or not asked about. */
  const notRuledOut = useCallback(async (error: unknown) => {
    await reread();
    const failure = rulingFailure(error);
    const reason = failure === 'failed' ? knownFailure(error) : undefined;
    toast.show(t(`errors.${failure}`), 'error', undefined, reason ? { description: reason } : undefined);
  }, [knownFailure, reread, t, toast]);

  /**
   * What saying one answer is not so would do, for the question before it. `shown` identifies the
   * claims the panel read; other ones by now are refused. `null` after saying why.
   */
  const askRuleOut = useCallback(async ({ slug, says, answer }: AnswerRef, shown: readonly string[]): Promise<RuleOutAsk | null> => {
    if (!rootPath) return null;
    try {
      return await nativeOrganizationAskRuleOut(rootPath, { slug, says, answer, shown, today: todayStamp() });
    } catch (error) {
      await notRuledOut(error);
      return null;
    }
  }, [notRuledOut, rootPath]);

  // One ruling at a time: a second press while the first is being written changes nothing.
  const rulingRef = useRef(false);
  /**
   * Says one answer is not so: it is ruled out and stays in its document. `true` once written; a
   * refusal is said here. Never tried again by itself: a file changed since the question holds what
   * the person did not see.
   */
  const ruleOut = useCallback(async ({ slug, says, answer }: AnswerRef, asked: RuleOutAsk): Promise<boolean> => {
    if (!rootPath || rulingRef.current) return false;
    rulingRef.current = true;
    try {
      const ruling = await withinAppWriteWindow(rootPath, () => nativeOrganizationRuleOut(rootPath, { slug, says, answer, asked, today: todayStamp() }), slug);
      if (!ruling) return false;
      await reread();
      offerUndo(t('map.hand.notSo.done'), { touched: new Set([slug, answer]), receipt: { ruledOn: slug, ruling } });
      return true;
    } catch (error) {
      await notRuledOut(error);
      return false;
    } finally {
      rulingRef.current = false;
    }
  }, [notRuledOut, offerUndo, reread, rootPath, t]);

  /** Gives the last write's Undo up, so its line and its notice leave the screen. */
  const letGoOfLast = useCallback(() => {
    if (!lastKey) return;
    keepLastWrite(lastKey, null);
    toast.dismiss(lastKey);
  }, [lastKey, toast]);

  return { addDocument, addRelation, askRuleOut, describe, letGoOfLast, lookAt, remove, ruleOut, undo, last };
}
