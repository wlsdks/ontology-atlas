import { nativeOrganizationRelationChoices } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { OrganizationMapDocumentType } from '@/widgets/organization-map';

export const DOCUMENT_TYPES: readonly OrganizationMapDocumentType[] = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'];

let lastTypeMade: OrganizationMapDocumentType = 'role';

/** The type a new node starts on: the last one made this session, else a role. Memory only. */
export function typeToMake(): OrganizationMapDocumentType {
  return lastTypeMade;
}

export function rememberTypeMade(type: OrganizationMapDocumentType): void {
  lastTypeMade = type;
}

/** One relation the form can offer: `from` says `says` of `to`. */
export interface RelationOption {
  from: string;
  says: string;
  to: string;
}

interface End {
  slug: string;
  type: OrganizationMapDocumentType;
}

/** The relations each ordered pair of types allows, in the shape's order: `from>to` to names. */
export type RelationTable = ReadonlyMap<string, readonly string[]>;

const pairKey = (from: OrganizationMapDocumentType, to: OrganizationMapDocumentType) => `${from}>${to}`;

/**
 * What the form offers between `picked` (where the drawing started) and `target`: the relations
 * `picked` may say of `target` first, then those `target` may say of `picked`, each in the
 * shape's order. Empty when the two types allow none either way.
 */
export function relationOptions(picked: End, target: End, table: RelationTable): RelationOption[] {
  const forward = table.get(pairKey(picked.type, target.type)) ?? [];
  const backward = table.get(pairKey(target.type, picked.type)) ?? [];
  return [
    ...forward.map((says) => ({ from: picked.slug, says, to: target.slug })),
    ...backward.map((says) => ({ from: target.slug, says, to: picked.slug })),
  ];
}

/** The types a document of `type` can be joined to in either direction. */
export function joinableTypes(type: OrganizationMapDocumentType, table: RelationTable): Set<OrganizationMapDocumentType> {
  const joinable = new Set<OrganizationMapDocumentType>();
  for (const other of DOCUMENT_TYPES) {
    if ((table.get(pairKey(type, other))?.length ?? 0) > 0 || (table.get(pairKey(other, type))?.length ?? 0) > 0) joinable.add(other);
  }
  return joinable;
}

/** The slugs of `documents`, besides `from` itself, that some relation joins to `from` either way. */
export function joinableSlugs(from: End, documents: readonly End[], table: RelationTable): Set<string> {
  const types = joinableTypes(from.type, table);
  return new Set(documents.filter((document) => document.slug !== from.slug && types.has(document.type)).map((document) => document.slug));
}

let tableRead: Promise<RelationTable | null> | null = null;

/**
 * The shape's relation table, asked of the app once per session (it is fixed in the build): 49
 * pairs of types. `null` outside the app; a failed read is asked again next time.
 */
export function readRelationTable(): Promise<RelationTable | null> {
  tableRead ??= (async () => {
    const rows = await Promise.all(
      DOCUMENT_TYPES.flatMap((from) => DOCUMENT_TYPES.map(async (to) => [pairKey(from, to), await nativeOrganizationRelationChoices(from, to)] as const)),
    );
    if (rows.some(([, choices]) => choices === null)) return null;
    return new Map(rows.map(([key, choices]) => [key, choices ?? []]));
  })().catch(() => {
    tableRead = null;
    return null;
  });
  return tableRead;
}
