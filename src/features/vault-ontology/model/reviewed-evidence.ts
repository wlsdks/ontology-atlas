import { useMemo } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useOpenFolderManifest, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { readArrivalMemory, writeArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { ReviewQueueRow } from '@/shared/lib/open-vault/validation-protocol';
import type { MapEvidence, StaleEvidencePath } from './use-map-evidence-states';
import { useReviewRows } from './use-review-rows';

/** A person's review that still holds: the day its document names, and the moment of one written in this run. */
export interface StandingReview {
  day: string;
  at?: string;
}

const timesKey = (identity: string) => `${identity}:review-times`;
const timesOf = (identity: string) => readArrivalMemory<Readonly<Record<string, string>>>(timesKey(identity)) ?? {};

/** Keeps when `slug` was reviewed, which its document holds only as a day; `null` forgets it. Kept before the write, whose reading asks for it. */
export function keepReviewTime(identity: string, slug: string, at: string | null): void {
  const { [slug]: _before, ...rest } = timesOf(identity);
  writeArrivalMemory(timesKey(identity), at === null ? rest : { ...rest, [slug]: at });
}

/** Every review that still stands: a document in the review queue changed since, or waits. O(docs). */
export function standingReviews(docs: readonly Pick<VaultDoc, 'slug' | 'frontmatter'>[], waiting: readonly Pick<ReviewQueueRow, 'slug'>[], times: Readonly<Record<string, string>>): ReadonlyMap<string, StandingReview> {
  const waits = new Set(waiting.map((row) => row.slug));
  const standing = new Map<string, StandingReview>();
  for (const { slug, frontmatter } of docs) {
    const day = frontmatter?.reviewed_at;
    if (frontmatter?.review_state !== 'confirmed' || typeof day !== 'string' || waits.has(slug)) continue;
    standing.set(slug, { day, ...(times[slug] ? { at: times[slug] } : {}) });
  }
  return standing;
}

/** A day as `reviewed_at` writes it, in the reader's own time zone. */
export const localDay = (at: Date) => at.toLocaleDateString('sv-SE');

/**
 * Whether the review came after the code moved or its file was deleted. On the day itself a deleted
 * file counts as seen, and changed code only when the review was written later in this run.
 */
function answers({ day, at }: StandingReview, { gone, changedAt }: Pick<StaleEvidencePath, 'gone' | 'changedAt'>): boolean {
  if (changedAt === null) return gone;
  const moved = localDay(new Date(changedAt));
  if (day !== moved) return day > moved;
  return gone || (at !== undefined && Date.parse(at) >= Date.parse(changedAt));
}

/**
 * `evidence` once people's standing reviews are heard: a concept reviewed after its code moved is
 * current, whether or not its document is committed yet. A file that is gone stays gone, with the day
 * somebody said the document still holds. O(stale).
 */
export function afterReviews(evidence: MapEvidence, standing: ReadonlyMap<string, StandingReview>): MapEvidence {
  const answered = [...evidence.stalePaths].flatMap(([id, stale]) => {
    const review = stale.docSlug === null ? undefined : standing.get(stale.docSlug);
    return review && answers(review, stale) ? [{ id, stale, day: review.day }] : [];
  });
  if (answered.length === 0) return evidence;
  const [states, movedPaths, stalePaths] = [new Map(evidence.states), new Map(evidence.movedPaths), new Map(evidence.stalePaths)];
  for (const { id, stale, day } of answered) {
    if (stale.gone) {
      stalePaths.set(id, { ...stale, reviewedOn: day });
      continue;
    }
    states.set(id, 'current');
    movedPaths.delete(id);
    stalePaths.delete(id);
  }
  return { ...evidence, states, movedPaths, stalePaths };
}

/** `evidence` as every screen counts it, so a review takes a concept off all of them at once. */
export function useReviewedEvidence(evidence: MapEvidence): MapEvidence {
  const identity = useVaultSessionIdentityScope();
  const { docs } = useOpenFolderManifest();
  const { rows, reading } = useReviewRows();
  return useMemo(
    () => (reading || evidence.stalePaths.size === 0 ? evidence : afterReviews(evidence, standingReviews(docs, rows, timesOf(identity)))),
    [docs, evidence, identity, reading, rows],
  );
}
