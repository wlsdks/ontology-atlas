import { useMemo } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import { useOpenFolderManifest } from '@/entities/vault-session';
import type { MapEvidence, StaleEvidencePath } from './use-map-evidence-states';
import { useReviewRows } from './use-review-rows';

/** When a document says that a person reviewed it. */
export interface ReviewTime {
  /** `YYYY-MM-DD`: the day as written, or the reader's own day of a written moment. */
  day: string;
  /** The moment in epoch ms; null where only the day is written. */
  at: number | null;
}

const WRITTEN = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

const localDay = (at: Date) => at.toLocaleDateString('sv-SE');

/** What `reviewed_at` says; null for anything that is no day and no time of one. */
export function readReviewTime(value: unknown): ReviewTime | null {
  const [, day, time] = typeof value === 'string' ? (WRITTEN.exec(value) ?? []) : [];
  // An engine may roll February 31 over into March, so the day has to read back as written.
  const midnight = day ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (!day || Number.isNaN(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  if (!time) return { day, at: null };
  const at = Date.parse(value as string);
  return Number.isNaN(at) ? null : { day: localDay(new Date(at)), at };
}

/** `at` as `reviewed_at` is written: the reader's own clock with its offset, to the second. */
export function reviewMoment(at: Date): string {
  const offset = -at.getTimezoneOffset();
  const two = (part: number) => String(Math.trunc(part)).padStart(2, '0');
  const wall = new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 19);
  return `${wall}${offset < 0 ? '-' : '+'}${two(Math.abs(offset) / 60)}:${two(Math.abs(offset) % 60)}`;
}

/**
 * The reviews that count, by slug: of the documents Rust says still read as approved (`current`), the
 * ones that name a day or time that has been. O(docs).
 */
export function standingReviews(docs: readonly Pick<VaultDoc, 'slug' | 'frontmatter'>[], current: readonly string[], now = Date.now()): ReadonlyMap<string, ReviewTime> {
  const approved = new Set(current);
  const today = localDay(new Date(now));
  const standing = new Map<string, ReviewTime>();
  for (const { slug, frontmatter } of docs) {
    const review = approved.has(slug) ? readReviewTime(frontmatter?.reviewed_at) : null;
    if (review && (review.at === null ? review.day <= today : review.at <= now)) standing.set(slug, review);
  }
  return standing;
}

/**
 * Whether the review came after the code moved or its file was deleted. Where only the day is written
 * and it is that same day, a deleted file counts as seen and changed code does not.
 */
function answers({ day, at }: ReviewTime, { gone, changedAt }: Pick<StaleEvidencePath, 'gone' | 'changedAt'>): boolean {
  if (changedAt === null) return gone;
  if (at !== null) return at >= Date.parse(changedAt);
  const moved = localDay(new Date(changedAt));
  return day === moved ? gone : day > moved;
}

/**
 * `evidence` once people's standing reviews are heard: a concept reviewed after its code moved is
 * current, whether or not its document is committed yet. A file that is gone stays gone, with the day
 * somebody said the document still holds. O(stale).
 */
export function afterReviews(evidence: MapEvidence, standing: ReadonlyMap<string, ReviewTime>): MapEvidence {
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
  const { docs } = useOpenFolderManifest();
  const { current, reading } = useReviewRows();
  return useMemo(
    () => (reading || evidence.stalePaths.size === 0 ? evidence : afterReviews(evidence, standingReviews(docs, current))),
    [current, docs, evidence, reading],
  );
}
