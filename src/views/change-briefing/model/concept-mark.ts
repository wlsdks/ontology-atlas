import type { FileAnswer, FileReason } from '@/shared/lib/open-vault/evidence-protocol';

/**
 * Why a changed file marks a concept on Review: its document cites the file by path, or has its code
 * nearest. A file only its text names is no mark: over 20 merges such marks nearly doubled the
 * concepts named and led the list. Editing a concept's own document is told apart too.
 */
export type MarkReason = Extract<FileReason, { kind: 'path' | 'near' }>;

/** A concept of the open map a change touched, and the surest reason why. */
export interface ConceptMark { id: string; reason: MarkReason }

export const isCited = ({ reason }: { reason: MarkReason }): boolean => reason.kind !== 'near';

export function surerOf(one: MarkReason | undefined, other: MarkReason): MarkReason {
  return one && (one.kind === 'path' || other.kind === 'near') ? one : other;
}

/** The concepts a file touches as code, each by its id in the graph or the slug of its note. */
export function marksOf(answer: FileAnswer | undefined, by: 'concept' | 'note'): ConceptMark[] {
  if (answer?.kind !== 'touches') return [];
  return answer.marks.flatMap((mark) => (mark.reason.kind === 'path' || mark.reason.kind === 'near' ? [{ id: mark[by], reason: mark.reason }] : []));
}

/** The concepts, by id in the graph, whose document names the file in its text alone. */
export function namedInTextBy(answer: FileAnswer | undefined): string[] {
  return answer?.kind === 'touches' ? answer.marks.filter((mark) => mark.reason.kind === 'text').map((mark) => mark.concept) : [];
}

/** Each concept once, by its surest reason, in the order first met. O(marks). */
export function mergedMarks(marks: Iterable<ConceptMark>): ConceptMark[] {
  const reasons = new Map<string, MarkReason>();
  for (const { id, reason } of marks) reasons.set(id, surerOf(reasons.get(id), reason));
  return [...reasons].map(([id, reason]) => ({ id, reason }));
}
