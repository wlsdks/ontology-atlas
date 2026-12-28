import type { VaultDoc } from '@/entities/docs-vault';

export type RelationWord = 'depends_on' | 'related_to' | 'contains' | 'describes' | 'belongs_to' | 'is_a';

/** The relation each frontmatter field writes; the first field that names a concept says which it is. */
const FIELDS: readonly (readonly [field: string, word: RelationWord])[] = [
  ['dependencies', 'depends_on'], ['depends_on', 'depends_on'], ['relates', 'related_to'], ['relates_to', 'related_to'],
  ['domains', 'contains'], ['capabilities', 'contains'], ['elements', 'contains'], ['contains', 'contains'],
  ['describes', 'describes'], ['domain', 'belongs_to'], ['belongs_to', 'belongs_to'], ['broader', 'is_a'],
];

export interface RelationReason {
  slug: string;
  word: RelationWord;
  reason: string;
}

const named = (value: unknown) => (Array.isArray(value) ? value : [value]).map((each) => (typeof each === 'string' ? each.trim() : ''));

/** Why a document is related to others, as its own `relation_notes` say; a note about no relation it has is left out. */
export function relationReasons({ frontmatter }: Pick<VaultDoc, 'frontmatter'>): readonly RelationReason[] {
  const notes = frontmatter.relation_notes;
  if (typeof notes !== 'object' || notes === null || Array.isArray(notes)) return [];
  return Object.entries(notes).flatMap(([slug, reason]) => {
    const word = FIELDS.find(([field]) => named(frontmatter[field]).includes(slug))?.[1];
    return word === undefined || typeof reason !== 'string' || reason.trim() === '' ? [] : [{ slug, word, reason: reason.trim() }];
  });
}
