import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';

/**
 * The concepts that cite a changed file by path: the only ones Review lists and counts. A name in a
 * text and a folder nearby were measured and held back (`docs/features/change-briefing.md`), so
 * they are told of one file at a time ({@link hintOf}). Each by its id in the graph or the slug of
 * its note.
 */
export function citedBy(answer: FileAnswer | undefined, by: 'concept' | 'note'): string[] {
  if (answer?.kind !== 'touches') return [];
  return answer.marks.flatMap((mark) => (mark.reason.kind === 'path' ? [mark[by]] : []));
}

/** What the map has of a file no concept cites: those whose text names it, or the one whose code is nearest. */
export type Hint = { kind: 'text'; concepts: readonly string[] } | { kind: 'near'; concept: string; folder: string };

export function hintOf(answer: FileAnswer | undefined): Hint | null {
  if (answer?.kind !== 'touches' || citedBy(answer, 'concept').length > 0) return null;
  for (const { concept, reason } of answer.marks) if (reason.kind === 'near') return { kind: 'near', concept, folder: reason.folder };
  const concepts = answer.marks.flatMap((mark) => (mark.reason.kind === 'text' ? [mark.concept] : []));
  return concepts.length > 0 ? { kind: 'text', concepts } : null;
}
