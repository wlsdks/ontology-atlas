import { useEffect, useMemo, useState } from 'react';
import { buildReviewQueue, type ReviewQueueRow, type VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { useMapEvidenceStates, useOntologyInsight, type MapEvidenceAvailability } from '@/features/vault-ontology';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';
import { buildRecheck, type Recheck } from './recheck';

const NO_DOCS: readonly VaultDoc[] = [];

export interface RecheckReading {
  recheck: Recheck;
  availability: MapEvidenceAvailability;
  /** True until the first review read of this folder answers. */
  reading: boolean;
}

function reviewMarksKey(docs: readonly VaultDoc[]): string {
  const marks: string[] = [];
  for (const doc of docs) {
    const fm = doc.frontmatter ?? {};
    if (fm.review_state === undefined) continue;
    marks.push([doc.slug, doc.mtime ?? doc.updatedAt, fm.review_state, fm.review_note, fm.reviewed_by, fm.reviewed_digest].map(String).join('\0'));
  }
  return marks.join('\u0001');
}

/**
 * What the open folder asks a person to recheck, by the rules Documents and the map already use: the
 * review queue (`buildReviewQueue`) and the map's own Git walk (`useMapEvidenceStates`), so every
 * screen names the same concepts.
 */
export function useRecheck(): RecheckReading {
  const vault = useLocalVaultState('manifest', 'fileHandles');
  const docs = vault.manifest?.docs ?? NO_DOCS;
  const { insight } = useOntologyInsight();
  const evidence = useMapEvidenceStates({ nodes: insight?.nodes, enabled: true });
  const key = useMemo(() => reviewMarksKey(docs), [docs]);
  const [reviewRows, setReviewRows] = useState<ReviewQueueRow[] | null>(null);
  const fileHandles = vault.fileHandles;
  useEffect(() => {
    let cancelled = false;
    const marked = docs.filter((doc) => doc.frontmatter?.review_state !== undefined);
    void buildReviewQueue(marked, async (slug) => {
      const raw = await fileHandles.get(slug)?.getFile().then((file) => file.text()).catch(() => null) ?? null;
      return raw === null ? null : parseFrontmatter(raw).body;
    }).then((rows) => {
      if (!cancelled) setReviewRows(rows);
    });
    return () => {
      cancelled = true;
    };
    // A re-read keeps the previous rows on screen until it answers.
  }, [key, docs, fileHandles]);
  const recheck = useMemo(
    () => buildRecheck({ nodes: insight?.nodes ?? [], reviewRows: reviewRows ?? [], stalePaths: evidence.stalePaths }),
    [insight, reviewRows, evidence.stalePaths],
  );
  return { recheck, availability: evidence.availability, reading: reviewRows === null };
}
