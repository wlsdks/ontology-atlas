import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

const ancestorsOf = (slug: string | null, documents: ReadonlyMap<string, OrganizationMapDocument>): string[] => {
  const path: string[] = [];
  const seen = new Set<string>();
  for (let at = slug; at !== null && !seen.has(at); at = documents.get(at)?.unit?.parent ?? null) {
    seen.add(at);
    const title = documents.get(at)?.title;
    if (title) path.unshift(title);
  }
  return path;
};

/** Where a document stands: a unit's path under the top one, or the type of any other with the unit that holds it. */
export function sheetEyebrow(document: OrganizationMapDocument, documents: ReadonlyMap<string, OrganizationMapDocument>, type: string): string {
  if (document.type !== 'unit') return [type, document.home === null ? null : documents.get(document.home)?.title].filter(Boolean).join(', ');
  const [top, ...under] = ancestorsOf(document.unit?.parent ?? null, documents);
  return under.length > 0 ? under.join(' › ') : top ?? type;
}

/** A unit without what its place on the sheet already says: the one unit it is part of, with the sentence behind it. */
export function withoutOwnPlace(document: OverviewDocument): OverviewDocument {
  const isSaidByPlace = (relation: OverviewDocument['relations'][number]) => relation.says === 'part_of' && relation.answers.filter((answer) => answer.standing).length <= 1;
  return { ...document, relations: document.relations.filter((relation) => !isSaidByPlace(relation)) };
}
