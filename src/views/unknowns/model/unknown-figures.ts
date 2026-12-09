import type { RecordedUnknown, UnknownState } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

/** The band's three figures: the reader's four states, with a question and a reserved document both for a person. */
export type UnknownFigure = 'unread' | 'needsRun' | 'forYou';

export function figureOf(state: UnknownState): UnknownFigure {
  return state === 'question' || state === 'raised' ? 'forYou' : state;
}

/** Tells rows apart: one document may record the same sentence twice, never on the same line. */
export function unknownKey(row: Pick<RecordedUnknown, 'slug' | 'line'>): string {
  return `${row.slug}:${row.line ?? 'raised'}`;
}

export function figureCounts(rows: readonly RecordedUnknown[]): Record<UnknownFigure, number> {
  const counts: Record<UnknownFigure, number> = { unread: 0, needsRun: 0, forYou: 0 };
  for (const row of rows) counts[figureOf(row.state)] += 1;
  return counts;
}

export interface ConceptUnknowns {
  slug: string;
  rows: RecordedUnknown[];
}

/** One figure's rows by concept, concepts and rows in the reader's order; one pass, O(rows). */
export function figureGroups(rows: readonly RecordedUnknown[], figure: UnknownFigure): ConceptUnknowns[] {
  const groups = new Map<string, ConceptUnknowns>();
  for (const row of rows) {
    if (figureOf(row.state) !== figure) continue;
    const group = groups.get(row.slug);
    if (group) group.rows.push(row);
    else groups.set(row.slug, { slug: row.slug, rows: [row] });
  }
  return [...groups.values()];
}

/** The figure selected on arrival: For you when a person has anything to decide, else Not read yet. */
export function arrivalFigure(rows: readonly RecordedUnknown[]): UnknownFigure {
  return rows.some((row) => figureOf(row.state) === 'forYou') ? 'forYou' : 'unread';
}

/** The list's sections in reading order: what a person decides, what needs a run, then what no one has read. */
const LIST_FIGURE_ORDER: readonly UnknownFigure[] = ['forYou', 'needsRun', 'unread'];

/** One concept's rows in one section; the section's first concept carries the section's totals. */
export interface ListBlock extends ConceptUnknowns {
  figure: UnknownFigure;
  section: { rows: number; concepts: number } | null;
}

/** Every row in one list, a section per figure in `LIST_FIGURE_ORDER`, by concept within each; O(rows). */
export function listBlocks(rows: readonly RecordedUnknown[]): ListBlock[] {
  return LIST_FIGURE_ORDER.flatMap((figure) => {
    const groups = figureGroups(rows, figure);
    const total = groups.reduce((sum, group) => sum + group.rows.length, 0);
    return groups.map((group, order): ListBlock => ({
      ...group,
      figure,
      section: order === 0 ? { rows: total, concepts: groups.length } : null,
    }));
  });
}
