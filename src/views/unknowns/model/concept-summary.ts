import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import type { ConceptUnknowns } from './unknown-figures';

/** Every row by concept, every state together, in the reader's order; O(rows). */
export function conceptGroups(rows: readonly RecordedUnknown[]): ConceptUnknowns[] {
  const groups = new Map<string, ConceptUnknowns>();
  for (const row of rows) {
    const group = groups.get(row.slug);
    if (group) group.rows.push(row);
    else groups.set(row.slug, { slug: row.slug, rows: [row] });
  }
  return [...groups.values()];
}

/** The concepts holding the most rows, most first, the list's order breaking ties. */
export function busiestConcepts(groups: readonly ConceptUnknowns[], limit: number): { top: ConceptUnknowns[]; rest: number } {
  const ranked = groups.map((group, order) => ({ group, order }));
  ranked.sort((left, right) => right.group.rows.length - left.group.rows.length || left.order - right.order);
  return { top: ranked.slice(0, limit).map(({ group }) => group), rest: Math.max(0, groups.length - limit) };
}

/** The other rows one concept records, in the reader's order: the rest of its uncertainty section. */
export function conceptSiblings(rows: readonly RecordedUnknown[], row: RecordedUnknown): RecordedUnknown[] {
  return rows.filter((other) => other.slug === row.slug && other !== row);
}
