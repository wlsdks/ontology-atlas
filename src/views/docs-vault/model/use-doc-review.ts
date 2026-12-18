import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { VaultConflictError, useLocalVaultActions } from '@/entities/vault-session';
import { useAskOpenFolder } from '@/features/vault-ontology';
import { useToast } from '@/shared/ui';
import { useReviewQueue } from '../lib/use-review-queue';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { VaultManifest } from '@/entities/docs-vault';

export function useDocReview({
  scopedDocs,
  selectedSlug,
  selectedDoc,
}: {
  scopedDocs: VaultManifest['docs'];
  selectedSlug: string | null;
  selectedDoc: VaultManifest['docs'][number] | null;
}) {
  const { updateFrontmatter } = useLocalVaultActions();
  const askOpenFolder = useAskOpenFolder();
  const t = useTranslations('docsVault');
  const toast = useToast();
  const reviewQueue = useReviewQueue(scopedDocs);
  const selectedReviewRow = useMemo(
    () => reviewQueue.find((row) => row.slug === selectedSlug),
    [reviewQueue, selectedSlug],
  );
  const [reviewBusy, setReviewBusy] = useState(false);
  /**
   * A person's own write, through the conflict-guarded `updateFrontmatter`; the MCP server
   * refuses it, so the mark says that no Atlas tool wrote it. The digest is of the file as it is
   * now, so any later edit reads as changed.
   */
  const handleReviewWrite = useCallback(
    async (intent: 'confirm' | 'release') => {
      if (!selectedDoc) return;
      setReviewBusy(true);
      try {
        const patch: Record<string, string | null> =
          intent === 'release'
            ? {
                review_state: null,
                review_note: null,
                // Clearing only the state would leave `reviewedBy` reading as an approval nobody holds.
                reviewed_by: null,
                reviewed_at: null,
                reviewed_digest: null,
              }
            : {
                review_state: 'confirmed',
                reviewed_at: new Date().toLocaleDateString('sv-SE'),
                reviewed_digest: (
                  await askOpenFolder((at) => askValidation(at, { type: 'reviewDigest', slug: selectedDoc.slug }))
                ).digest,
                review_note: null,
              };
        await updateFrontmatter(selectedDoc.slug, patch, {
          expectedMtime: selectedDoc.mtime,
        });
      } catch (error) {
        if (error instanceof VaultConflictError) {
          toast.show(t('dialog.vaultConflict'), 'error');
        } else {
          toast.show(t('review.writeFailed'), 'error');
        }
        console.error('[docs-vault] review write failed', error);
      } finally {
        setReviewBusy(false);
      }
    },
    [askOpenFolder, selectedDoc, updateFrontmatter, toast, t],
  );
  return { reviewQueue, selectedReviewRow, reviewBusy, handleReviewWrite };
}
