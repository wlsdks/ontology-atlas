import { useCallback, useMemo } from 'react';
import type { VaultManifest } from '@/entities/docs-vault';
import { useMapEvidenceStates, useOntologyInsight, useReviewMark, useToReviewCounts } from '@/features/vault-ontology';
import { useReviewQueue } from '../lib/use-review-queue';

export function useDocReview({
  scopedDocs,
  selectedSlug,
  selectedDoc,
}: {
  scopedDocs: VaultManifest['docs'];
  selectedSlug: string | null;
  selectedDoc: VaultManifest['docs'][number] | null;
}) {
  const reviewQueue = useReviewQueue(scopedDocs);
  const nodes = useOntologyInsight().insight?.nodes;
  const reviewCount = useToReviewCounts(nodes, useMapEvidenceStates({ nodes, enabled: true }))?.total ?? 0;
  const selectedReviewRow = useMemo(
    () => reviewQueue.find((row) => row.slug === selectedSlug),
    [reviewQueue, selectedSlug],
  );
  const { busy: reviewBusy, confirm, release } = useReviewMark();
  const waited = selectedReviewRow !== undefined;
  const handleReviewWrite = useCallback(
    async (intent: 'confirm' | 'release') => {
      if (!selectedDoc) return;
      await (intent === 'release' ? release(selectedDoc) : confirm(selectedDoc, { waited }));
    },
    [confirm, release, selectedDoc, waited],
  );
  return { reviewCount, selectedReviewRow, reviewBusy, handleReviewWrite };
}
