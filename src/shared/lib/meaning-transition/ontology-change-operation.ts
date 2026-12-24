/** What a map write does, in the one word its review, its receipt and its meaning decision share. */
export type OntologyChangeOperation =
  | 'create'
  | 'update'
  | 'relate'
  | 'remove'
  | 'rename'
  | 'merge'
  | 'write';

/**
 * The word for each write tool whose operation its name alone decides. A receipt is built with it and
 * a meaning decision looks for it, so the two read this table and neither spells the word itself.
 */
export const OPERATION_OF_WRITE_TOOL = {
  add_relation: 'relate',
  add_relations: 'relate',
  add_concept: 'create',
  add_concepts: 'create',
  patch_concept: 'update',
  rename_concept: 'rename',
  merge_concepts: 'merge',
} as const satisfies Readonly<Record<string, OntologyChangeOperation>>;
