import { useCallback, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { fileAt, useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { replaceFile, versionOf } from '@/shared/lib/vault-folder/checked-save';
import { withOneRetry } from '@/shared/lib/organization/hand-write-failure';
import {
  nativeOrganizationAddDocument,
  nativeOrganizationAddRelation,
  nativeOrganizationUndoHandWrite,
  type HandBasis,
  type HandReceipt,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useKnownFailure } from '@/shared/lib/organization/use-known-failure';
import { useToast } from '@/shared/ui';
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

/** A document taken away by hand: its text and the place it stood at, so Undo puts both back. */
interface RemovalReceipt {
  removed: string;
  text: string;
  place: { slug: string; x: number; y: number } | null;
}

/** The last hand write of this session in a folder: memory only, never stored. */
export interface LastHandWrite {
  /** The documents whose panels offer its Undo. */
  touched: ReadonlySet<string>;
  receipt: HandReceipt | DescriptionReceipt | RemovalReceipt;
}

const slugOfPath = (path: string) => path.replace(/\.md$/u, '');

/** Every file a receipt names, as the slugs the folder's change toasts know them by. */
function receiptSlugs(receipt: LastHandWrite['receipt']): string[] {
  if ('slug' in receipt) return [receipt.slug];
  if ('removed' in receipt) return [receipt.removed];
  return [...receipt.created, ...receipt.changed].map((file) => slugOfPath(file.path));
}

const outsideTheApp = (): HandRefusal => ({ sentence: 'general', field: 'general', code: null, taken: null });

/**
 * The map's hand writes: a document, its description, a relation, a document's removal, and Undo of the last. Each write is marked as
 * the app's own so the folder's change toasts stay quiet, re-reads the map, and offers Undo in a
 * toast; the last one stays undoable from its documents' panels, also after the map was left, until
 * another write replaces it. A refusal comes back in plain words for the form to show; the folder changing under a
 * write is tried once more before it is.
 */
export function useHandWrites({ rootPath, reread }: { rootPath: string | null; reread: () => Promise<void> }) {
  const t = useTranslations('organization');
  const toast = useToast();
  const knownFailure = useKnownFailure();
  const { handle } = useLocalVaultState('handle');
  const { createDoc, deleteDoc, markSelfWrite, refresh, unmarkSelfWrite, updateFrontmatter } = useLocalVaultActions();
  const lastKey = rootPath && `${rootPath}:organization-map-last-write`;
  const [last, setLast] = useArrivalMemory<LastHandWrite | null>(lastKey, null);

  const undo = useCallback(async (receipt: LastHandWrite['receipt']) => {
    if (!rootPath) return;
    const marked = receiptSlugs(receipt);
    for (const slug of marked) markSelfWrite(slug);
    const forget = () => {
      if (lastKey && readArrivalMemory<LastHandWrite>(lastKey)?.receipt === receipt) setLast(null);
    };
    try {
      if ('removed' in receipt) {
        await createDoc(receipt.removed, receipt.text);
        if (receipt.place) holdPositions(rootPath, [...heldPositionsOf(rootPath).filter(({ slug }) => slug !== receipt.removed), receipt.place]);
      } else if (!('slug' in receipt)) await nativeOrganizationUndoHandWrite(rootPath, receipt);
      else if (handle) await replaceFile(await fileAt(handle, `${receipt.slug}.md`), receipt.before, { text: receipt.after });
    } catch (error) {
      // Refused, nothing was taken back: the marks go, or the ledger would swallow the next
      // outside change to these files; and this receipt can no longer be undone, so its line goes.
      for (const slug of marked) unmarkSelfWrite(slug);
      forget();
      const refusal = readHandRefusal(error, { undo: true });
      const words = t(`map.hand.refusal.${refusal.sentence}`);
      toast.show(words, 'error', undefined, refusal.code ? { description: knownFailure(error) ?? t('map.hand.codeLabel', { code: refusal.code }) } : undefined);
      return;
    }
    forget();
    await reread();
    toast.show(t('map.hand.undone'), 'success');
  }, [createDoc, handle, knownFailure, lastKey, markSelfWrite, reread, rootPath, setLast, t, toast, unmarkSelfWrite]);

  // Only the last hand write is undoable: a new one takes the earlier toast, and its Undo, away.
  const offeredRef = useRef<string | null>(null);
  const offerUndo = useCallback((message: string, write: LastHandWrite) => {
    setLast(write);
    const earlier = offeredRef.current;
    const id = toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(write.receipt) });
    // A toast of the same words is the same toast, already showing the new Undo.
    if (earlier !== null && earlier !== id) toast.dismiss(earlier);
    offeredRef.current = id;
  }, [setLast, t, toast, undo]);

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
   * puts the title back, as a new document has. Throws after saying why, so the field keeps the words.
   */
  const describe = useCallback(async (slug: string, title: string, text: string): Promise<void> => {
    if (!rootPath || !handle) return;
    const path = `${slug}.md`;
    const read = async () => {
      const file = await (await fileAt(handle, path)).getFile();
      const seen = await versionOf(file);
      if (!('text' in seen)) throw new Error(`${path} is not UTF-8 text`);
      return { text: seen.text, at: file.lastModified };
    };
    try {
      // A document made a moment ago may not be in the open folder's list yet.
      await refresh();
      const before = await read();
      await updateFrontmatter(slug, { summary: text.replace(/\s+/gu, ' ').trim() || title }, { expectedMtime: before.at });
      const after = await read();
      await reread();
      offerUndo(t('map.hand.description.saved'), { touched: new Set([slug]), receipt: { slug, before: before.text, after: after.text } });
    } catch (error) {
      toast.show(t('map.hand.description.failed'), 'error', undefined, { description: knownFailure(error) ?? t('map.hand.mayHaveChanged') });
      throw error;
    }
  }, [handle, knownFailure, offerUndo, refresh, reread, rootPath, t, toast, updateFrontmatter]);

  /** Removes the document's file, only while it still is what is read here. Throws after saying why. */
  const remove = useCallback(async (slug: string, title: string): Promise<void> => {
    if (!rootPath || !handle) return;
    try {
      const seen = await versionOf(await (await fileAt(handle, `${slug}.md`)).getFile());
      if (!('text' in seen)) throw new Error(`${slug}.md is not UTF-8 text`);
      const place = heldPositionsOf(rootPath).find((position) => position.slug === slug) ?? null;
      await deleteDoc(slug, { expectedText: seen.text });
      await reread();
      offerUndo(t('map.hand.remove.done', { title }), { touched: new Set(), receipt: { removed: slug, text: seen.text, place } });
    } catch (error) {
      toast.show(t('map.hand.remove.failed'), 'error', undefined, { description: knownFailure(error) ?? t('map.hand.mayHaveChanged') });
      throw error;
    }
  }, [deleteDoc, handle, knownFailure, offerUndo, reread, rootPath, t, toast]);

  return { addDocument, addRelation, describe, remove, undo, last };
}
