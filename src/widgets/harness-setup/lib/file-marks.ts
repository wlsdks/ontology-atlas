import type { SetupItem, SetupProblem } from '../model/harness-setup';

/**
 * One mark per item in a Setup cell: what a person reads before any name. The problem shape is one
 * diamond named by its kind: `missing` is a hook script the config names and the disk lacks, `over`
 * the Codex file past its size cap. `split` is a skill or subagent whose twin differs; `empty` is a
 * file with nothing in it; `slot` stands alone in a category with no items, so the cell keeps its shape.
 */
export type FileMarkKind = 'filled' | 'empty' | 'missing' | 'over' | 'split' | 'slot';

/** Each item that holds a problem, by its key, with the problem's kind. */
export type ProblemKinds = ReadonlyMap<string, SetupProblem['kind']>;

const isProblem = (kind: FileMarkKind) => kind === 'missing' || kind === 'over';

/** Marks a cell draws before it writes `+n`. */
export const FILE_MARKS_MAX = 12;

export interface FileMarks {
  marks: FileMarkKind[];
  /** Items past `FILE_MARKS_MAX`, written as `+n`. */
  overflow: number;
}

type MarkedItem = Pick<SetupItem, 'key' | 'hasContent' | 'bytes' | 'hookStatus' | 'differsFrom'>;

/**
 * A command or a `package.json` script has no file and no byte count, so it is never `empty`; a
 * file is empty when the scan read none of it or it has no bytes.
 */
export function fileMarkKind(item: MarkedItem, problemKinds: ProblemKinds): Exclude<FileMarkKind, 'slot'> {
  const problem = problemKinds.get(item.key);
  if (item.hookStatus === 'missing' || problem === 'hook-missing') return 'missing';
  if (problem === 'codex-cap') return 'over';
  if (item.differsFrom) return 'split';
  if (item.bytes === 0 || (item.bytes !== null && !item.hasContent)) return 'empty';
  return 'filled';
}

/**
 * The marks of one cell, problems first so the cap never hides one; otherwise the items' order.
 * `count` is the category's size when the app read more than the report lists (hooks from every
 * settings file): the extra items draw as plain marks. O(items).
 */
export function fileMarks(
  items: readonly MarkedItem[],
  problemKinds: ProblemKinds,
  count: number = items.length,
): FileMarks {
  const total = Math.max(count, items.length);
  if (total === 0) return { marks: ['slot'], overflow: 0 };
  const kinds = items.map((item) => fileMarkKind(item, problemKinds));
  for (let extra = items.length; extra < total; extra += 1) kinds.push('filled');
  const ordered = [...kinds.filter(isProblem), ...kinds.filter((kind) => !isProblem(kind))];
  return {
    marks: ordered.slice(0, FILE_MARKS_MAX),
    overflow: Math.max(0, total - FILE_MARKS_MAX),
  };
}

/** How many of a category's items draw each mark, so a cell can say in words what its marks show. O(items). */
export function markCounts(items: readonly MarkedItem[], problemKinds: ProblemKinds): Readonly<Record<'split' | 'empty', number>> {
  let split = 0;
  let empty = 0;
  for (const item of items) {
    const kind = fileMarkKind(item, problemKinds);
    if (kind === 'split') split += 1;
    else if (kind === 'empty') empty += 1;
  }
  return { split, empty };
}
