import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultActions } from '@/entities/vault-session';
import {
  nativeOrganizationAddDocument,
  nativeOrganizationAddRelation,
  nativeOrganizationUndoHandWrite,
  type HandBasis,
  type HandReceipt,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';
import type { OrganizationMapDocumentType } from '@/widgets/organization-map';

import { readHandRefusal, withOneRetry, type HandRefusal } from './hand-refusal';
import { heldPositionsOf, holdPositions, todayStamp } from './use-organization-map-read';

/** The read log every relation write enters its note in. */
const READ_LOG_SLUG = 'organization/_log';

/** The last hand write of this session in a folder: memory only, never stored. */
export interface LastHandWrite {
  rootPath: string;
  /** The documents whose panels offer its Undo. */
  touched: ReadonlySet<string>;
  receipt: HandReceipt;
}

const slugOfPath = (path: string) => path.replace(/\.md$/u, '');

/** Every file a receipt names, as the slugs the folder's change toasts know them by. */
function receiptSlugs(receipt: HandReceipt): string[] {
  return [...receipt.created, ...receipt.changed].map((file) => slugOfPath(file.path));
}

const outsideTheApp = (): HandRefusal => ({ sentence: 'general', field: 'general', code: null, taken: null });

/**
 * The map's hand writes: a document, a relation, and Undo of the last. Each write is marked as
 * the app's own so the folder's change toasts stay quiet, re-reads the map, and offers Undo in a
 * toast; the last one stays undoable from its documents' panels until another write replaces
 * it. A refusal comes back in plain words for the form to show; the folder changing under a
 * write is tried once more before it is.
 */
export function useHandWrites({ rootPath, reread }: { rootPath: string | null; reread: () => Promise<void> }) {
  const t = useTranslations('organization');
  const toast = useToast();
  const { markSelfWrite } = useLocalVaultActions();
  const [last, setLast] = useState<LastHandWrite | null>(null);

  const undo = useCallback(async (receipt: HandReceipt) => {
    if (!rootPath) return;
    for (const slug of receiptSlugs(receipt)) markSelfWrite(slug);
    const forget = () => setLast((current) => (current?.receipt === receipt ? null : current));
    try {
      await nativeOrganizationUndoHandWrite(rootPath, receipt);
      forget();
      await reread();
      toast.show(t('map.hand.undone'), 'success');
    } catch (error) {
      // Refused, nothing was taken back: this receipt can no longer be undone, so its line goes.
      forget();
      const refusal = readHandRefusal(error, { undo: true });
      const words = t(`map.hand.refusal.${refusal.sentence}`);
      toast.show(words, 'error', undefined, refusal.code ? { description: t('map.hand.codeLabel', { code: refusal.code }) } : undefined);
    }
  }, [markSelfWrite, reread, rootPath, t, toast]);

  const offerUndo = useCallback((message: string, write: LastHandWrite) => {
    setLast(write);
    toast.show(message, 'success', { label: t('undo'), onClick: () => void undo(write.receipt) });
  }, [t, toast, undo]);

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
      offerUndo(t('map.hand.added', { title }), { rootPath, touched: new Set([added.slug]), receipt: added.receipt });
      return { slug: added.slug };
    } catch (error) {
      return readHandRefusal(error);
    }
  }, [markSelfWrite, offerUndo, reread, rootPath, t]);

  /** States `from` `says` `to` as told or seen, in one sentence; `null` once written, or the refusal. */
  const addRelation = useCallback(async (relation: { from: string; says: string; to: string; basis: HandBasis; by: string | null; when: string; sentence: string }): Promise<HandRefusal | null> => {
    if (!rootPath) return outsideTheApp();
    markSelfWrite(relation.from);
    markSelfWrite(READ_LOG_SLUG);
    try {
      const added = await withOneRetry(() => nativeOrganizationAddRelation(rootPath, { ...relation, today: todayStamp() }));
      if (!added) return outsideTheApp();
      for (const slug of [slugOfPath(added.note), ...receiptSlugs(added.receipt)]) markSelfWrite(slug);
      await reread();
      offerUndo(t('map.hand.relationAdded'), { rootPath, touched: new Set([relation.from, relation.to]), receipt: added.receipt });
      return null;
    } catch (error) {
      return readHandRefusal(error);
    }
  }, [markSelfWrite, offerUndo, reread, rootPath, t]);

  const shown = last && last.rootPath === rootPath ? last : null;
  return { addDocument, addRelation, undo, last: shown };
}
