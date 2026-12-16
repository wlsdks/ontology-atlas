import { useEffect, useMemo, useState } from 'react';
import { buildReviewQueue, type ReviewQueueRow, type VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { useMapCheckRecheck, type MapCheckRecheck, type SchedulesRunnerValue } from '@/features/library-rounds';
import { useMapEvidenceStates, useOntologyInsight, type MapEvidenceAvailability } from '@/features/vault-ontology';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';
import { buildRecheck, type Recheck } from './recheck';

const NO_DOCS: readonly VaultDoc[] = [];

/** The nightly map check as To recheck shows it. */
export interface RecheckMapCheck {
  found: MapCheckRecheck;
  /** The folder's check, when one is scheduled: with none finished, its row is the next step and not a second schedule. */
  scheduleId: string | null;
}

export interface RecheckReading {
  recheck: Recheck;
  availability: MapEvidenceAvailability;
  /** True until the first review read of this folder, and of its last map check, answers. */
  reading: boolean;
  /** Null where no check belongs: the example, a folder without concepts, one outside Git that never had a check. */
  mapCheck: RecheckMapCheck | null;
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
 * screen names the same concepts, with what the last finished map check alone can find.
 */
export function useRecheck(runner: SchedulesRunnerValue | null): RecheckReading {
  const vault = useLocalVaultState('manifest', 'fileHandles', 'example');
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
  const checks = runner && runner.storeStatus !== 'no-vault' && !vault.example && (insight?.nodes.length ?? 0) > 0 ? runner.mapCheck : null;
  const found = useMapCheckRecheck(checks);
  const shown = checks !== null && !(found.state === 'none' && runner?.inRepository === false);
  const mapCheck = useMemo(
    () => (shown ? { found, scheduleId: checks?.schedules[0]?.id ?? null } : null),
    [checks, found, shown],
  );
  const recheck = useMemo(
    () => buildRecheck({ nodes: insight?.nodes ?? [], reviewRows: reviewRows ?? [], stalePaths: evidence.stalePaths, mapCheck: mapCheck?.found }),
    [insight, reviewRows, evidence.stalePaths, mapCheck],
  );
  return { recheck, availability: evidence.availability, reading: reviewRows === null || mapCheck?.found.state === 'reading', mapCheck };
}
