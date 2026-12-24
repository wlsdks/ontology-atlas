import type { RecordedUnknown, UnknownState } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { reservedDocuments } from './settle-batch';

/** The band's figures: `question` is answered, `kept` is a document a person reserved to decide. */
export type UnknownFigure = 'unread' | 'needsRun' | 'question' | 'kept';

/** Needs you folds a reserved document's questions into its one row, so they stand under `kept` here too. */
export function figureOf(state: UnknownState, reserved: boolean): UnknownFigure {
  if (state === 'raised' || (state === 'question' && reserved)) return 'kept';
  return state;
}

/** Tells rows apart: one document may record the same sentence twice, never on the same line. */
export function unknownKey(row: Pick<RecordedUnknown, 'slug' | 'line'>): string {
  return `${row.slug}:${row.line ?? 'raised'}`;
}

/** How many of each: a reserved document counts once, whatever it still asks. */
export function figureCounts(rows: readonly RecordedUnknown[]): Record<UnknownFigure, number> {
  const reserved = reservedDocuments(rows);
  const counts: Record<UnknownFigure, number> = { unread: 0, needsRun: 0, question: 0, kept: reserved.size };
  for (const row of rows) {
    const figure = figureOf(row.state, reserved.has(row.slug));
    if (figure !== 'kept') counts[figure] += 1;
  }
  return counts;
}

export interface ConceptUnknowns {
  slug: string;
  rows: RecordedUnknown[];
}

/** One figure's rows by concept, concepts and rows in the order given; one pass, O(rows). */
export function figureGroups(rows: readonly RecordedUnknown[], figure: UnknownFigure): ConceptUnknowns[] {
  const reserved = reservedDocuments(rows);
  const groups = new Map<string, ConceptUnknowns>();
  for (const row of rows) {
    if (figureOf(row.state, reserved.has(row.slug)) !== figure) continue;
    const group = groups.get(row.slug);
    if (group) group.rows.push(row);
    else groups.set(row.slug, { slug: row.slug, rows: [row] });
  }
  return [...groups.values()];
}

/** The list's sections in reading order: what a person answers and decides, what needs a run, then what no one has read. */
const LIST_FIGURE_ORDER: readonly UnknownFigure[] = ['question', 'kept', 'needsRun', 'unread'];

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
