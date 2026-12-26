import { useCallback, useMemo } from 'react';
import { useLocale } from 'use-intl';
import type { VaultManifest } from '@/entities/docs-vault';
import { useReviewMark } from '@/entities/vault-session';
import { useMapEvidenceStates, useOntologyInsight, useToReviewCounts } from '@/features/vault-ontology';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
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
  const locale = useLocale();
  const reviewQueue = useReviewQueue(scopedDocs);
  const nodes = useOntologyInsight().insight?.nodes;
  const toReview = useToReviewCounts(nodes, useMapEvidenceStates({ nodes, enabled: true }));
  const selectedReviewRow = useMemo(
    () => reviewQueue.find((row) => row.slug === selectedSlug),
    [reviewQueue, selectedSlug],
  );
  const { busy: reviewBusy, confirm, release } = useReviewMark();
  const waited = selectedReviewRow !== undefined;
  const handleReviewWrite = useCallback(
    async (intent: 'confirm' | 'release') => {
      if (!selectedDoc) return;
      // The notice names the document as the page does.
      const named = { ...selectedDoc, title: resolveLocaleDisplayName(selectedDoc.frontmatter, locale, selectedDoc.title) };
      await (intent === 'release' ? release(named) : confirm(named, { waited }));
    },
    [confirm, locale, release, selectedDoc, waited],
  );
  return { toReview, selectedReviewRow, reviewBusy, handleReviewWrite };
}
