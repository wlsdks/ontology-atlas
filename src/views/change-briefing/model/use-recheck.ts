import { useEffect, useMemo } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useMapCheckRecheck, type MapCheckRecheck, type SchedulesRunnerValue } from '@/features/library-rounds';
import { useMapEvidenceStates, useOntologyInsight, useReviewRows, type MapEvidenceAvailability, type ReviewMarks } from '@/features/vault-ontology';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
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

type AnsweredReviews = ReadonlyMap<string, { mark: ReviewMarks[string]; changedAt: string | null }>;
const NONE_ANSWERED: AnsweredReviews = new Map();

/** By document reviewed in this run, when its code had last moved as the review was first seen here. */
function useAnswered(marks: ReviewMarks, changedAtOf: ReadonlyMap<string, string | null>): ReadonlyMap<string, string | null> {
  const identity = useVaultSessionIdentityScope();
  const [held, setHeld] = useArrivalMemory(`${identity}:recheck-answered`, NONE_ANSWERED);
  const answered = useMemo<AnsweredReviews>(() => new Map(Object.entries(marks).map(([slug, mark]) => {
    const known = held.get(slug);
    return [slug, known?.mark === mark ? known : { mark, changedAt: changedAtOf.get(slug) ?? null }];
  })), [changedAtOf, held, marks]);
  const isHeld = answered.size === held.size && [...answered].every(([slug, answer]) => held.get(slug) === answer);
  useEffect(() => {
    if (!isHeld) setHeld(answered);
  }, [answered, isHeld, setHeld]);
  return useMemo(() => new Map([...answered].map(([slug, { changedAt }]) => [slug, changedAt])), [answered]);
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
  const changedAtOf = useMemo(() => new Map((insight?.nodes ?? []).flatMap((node) => {
    const stale = evidence.stalePaths.get(node.id);
    return stale && node.evidenceIds[0] ? [[node.evidenceIds[0], stale.changedAt ?? null] as const] : [];
  })), [evidence.stalePaths, insight]);
  const reviewedNow = useAnswered(marks, changedAtOf);
  const recheck = useMemo(
    () => buildRecheck({
      nodes: insight?.nodes ?? [],
      reviewRows: review.rows,
      stalePaths: evidence.stalePaths,
      reviewedOn: standingReviews(docs, review.rows),
      reviewedNow,
      mapCheck: mapCheck?.found,
      locale,
    }),
    [insight, review.rows, evidence.stalePaths, docs, reviewedNow, mapCheck, locale],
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
