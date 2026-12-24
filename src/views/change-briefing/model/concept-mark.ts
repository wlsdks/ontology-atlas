import type { FileAnswer, FileReason } from '@/shared/lib/open-vault/evidence-protocol';

/** Why a changed file marks a concept, the surest first. Editing a concept's own document is told apart. */
export type MarkReason = Exclude<FileReason, { kind: 'document' }>;

/** A concept of the open map a change touched, and the surest reason why. */
export interface ConceptMark { id: string; reason: MarkReason }

const SUREST: readonly MarkReason['kind'][] = ['path', 'text', 'near'];

/** The concept's document names the file, by path or in its text; nearness is a likeness only. */
export const isCited = ({ reason }: { reason: MarkReason }): boolean => reason.kind !== 'near';

export function surerOf(one: MarkReason | undefined, other: MarkReason): MarkReason {
  return one && SUREST.indexOf(one.kind) <= SUREST.indexOf(other.kind) ? one : other;
}

/** The concepts a file touches as code, each by its id in the graph or the slug of its note. */
export function marksOf(answer: FileAnswer | undefined, by: 'concept' | 'note'): ConceptMark[] {
  if (answer?.kind !== 'touches') return [];
  return answer.marks.flatMap((mark) => (mark.reason.kind === 'document' ? [] : [{ id: mark[by], reason: mark.reason }]));
}

/** Each concept once, by its surest reason, in the order first met. O(marks). */
export function mergedMarks(marks: Iterable<ConceptMark>): ConceptMark[] {
  const reasons = new Map<string, MarkReason>();
  for (const { id, reason } of marks) reasons.set(id, surerOf(reasons.get(id), reason));
  return [...reasons].map(([id, reason]) => ({ id, reason }));
}
