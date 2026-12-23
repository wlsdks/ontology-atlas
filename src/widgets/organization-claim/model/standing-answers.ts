import type { OverviewAnswer, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The answers a relation of a document stands on now; the overview puts them first. */
export function standingAnswers(document: OverviewDocument | undefined, says: string): OverviewAnswer[] {
  const relation = document?.relations.find((candidate) => candidate.says === says);
  return relation ? relation.answers.filter((answer) => answer.standing) : [];
}

/** A role's holder as the role's standing `held_by` answers it; empty when nobody is named. */
export function holderOf(documents: ReadonlyMap<string, OverviewDocument>, roleSlug: string | null): string {
  if (!roleSlug) return '';
  return standingAnswers(documents.get(roleSlug), 'held_by').map((answer) => answer.answer).join(', ');
}

/** What a document says it is about, beyond its title: one made by hand carries its title there until someone writes more. */
export function ownSummary(document: Pick<OverviewDocument, 'title' | 'summary'>): string | null {
  return document.summary && document.summary.trim() !== document.title.trim() ? document.summary : null;
}
