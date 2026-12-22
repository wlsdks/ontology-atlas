import { useMemo } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { useMapCheckRecheck, type MapCheckRecheck, type SchedulesRunnerValue } from '@/features/library-rounds';
import { useMapEvidenceStates, useOntologyInsight, useReviewRows, type MapEvidenceAvailability, type ReviewMarks } from '@/features/vault-ontology';
import type { CodeSource } from '@/shared/lib/open-vault/evidence-protocol';
import type { ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';
import { buildRecheck, type Recheck } from './recheck';

/** The nightly map check as To recheck shows it. */
export interface RecheckMapCheck {
  found: MapCheckRecheck;
  /** The folder's check, when one is scheduled: with none finished, its row is the next step and not a second schedule. */
  scheduleId: string | null;
}

export interface RecheckReading {
  recheck: Recheck;
  availability: MapEvidenceAvailability;
  /** Each repository a file that is gone was looked for in. */
  searched: readonly CodeSource[];
  /** Connected code folders that cannot be read now. */
  unreached: readonly CodeSource[];
  /** Concepts whose cited files were all found and unmoved. */
  intact: number;
  /** The rows are not known yet: the folder is still opening, or its reviews or its Git were never answered. */
  unread: boolean;
  /** `unread`, or the last map check's result is still being read. */
  reading: boolean;
  /** Null where no check belongs: the example, a folder without concepts, one outside Git that never had a check. */
  mapCheck: RecheckMapCheck | null;
}

const NO_DOCS: readonly VaultDoc[] = [];

/** The day of every review that still stands: a document in the review queue changed since, or waits. */
function standingReviews(docs: readonly VaultDoc[], waiting: readonly ReviewQueueRow[]): ReadonlyMap<string, string> {
  const waits = new Set(waiting.map((row) => row.slug));
  const days = new Map<string, string>();
  for (const { slug, frontmatter } of docs) {
    const day = frontmatter.reviewed_at;
    if (frontmatter.review_state === 'confirmed' && typeof day === 'string' && !waits.has(slug)) days.set(slug, day);
  }
  return days;
}

/**
 * What the open folder asks a person to recheck, by the rules Documents and the map already use: the
 * review queue (`useReviewRows`) and the map's own Git walk (`useMapEvidenceStates`), so every
 * screen names the same concepts, with what the last finished map check alone can find.
 */
export function useRecheck(runner: SchedulesRunnerValue | null, marks: ReviewMarks): RecheckReading {
  const vault = useLocalVaultState('example', 'isReloadingSameVault', 'manifest', 'status');
  const docs = vault.manifest?.docs ?? NO_DOCS;
  const { insight } = useOntologyInsight();
  const evidence = useMapEvidenceStates({ nodes: insight?.nodes, enabled: true });
  const review = useReviewRows();
  const checks = runner && runner.storeStatus !== 'no-vault' && !vault.example && (insight?.nodes.length ?? 0) > 0 ? runner.mapCheck : null;
  const found = useMapCheckRecheck(checks);
  const shown = checks !== null && !(found.state === 'none' && runner?.inRepository === false);
  const mapCheck = useMemo(
    () => (shown ? { found, scheduleId: checks?.schedules[0]?.id ?? null } : null),
    [checks, found, shown],
  );
  const locale = useLocale();
  const recheck = useMemo(
    () => buildRecheck({
      nodes: insight?.nodes ?? [],
      reviewRows: review.rows,
      stalePaths: evidence.stalePaths,
      reviewedOn: standingReviews(docs, review.rows),
      reviewedNow: new Set(Object.keys(marks)),
      mapCheck: mapCheck?.found,
      locale,
    }),
    [insight, review.rows, evidence.stalePaths, docs, marks, mapCheck, locale],
  );
  const intact = useMemo(() => [...evidence.states.values()].filter((state) => state === 'current').length, [evidence.states]);
  const searched = useMemo(() => {
    const byRoot = new Map<string, CodeSource>();
    for (const { gone, source } of evidence.stalePaths.values()) if (gone) byRoot.set(source.root, source);
    return [...byRoot.values()];
  }, [evidence.stalePaths]);
  // Until the folder has opened it seems to hold no concepts, which reads as nothing to review.
  const isOpening = !vault.isReloadingSameVault && (vault.status === 'loading' || (vault.status === 'opening' && vault.manifest === null));
  const unread = isOpening || review.reading || evidence.availability === 'reading';
  return { recheck, availability: evidence.availability, searched, unreached: evidence.unreached, intact, unread, reading: unread || mapCheck?.found.state === 'reading', mapCheck };
}
