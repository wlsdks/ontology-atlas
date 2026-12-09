import type { SetupItem } from '../model/harness-setup';

/**
 * One mark per item in a Setup cell: what a person reads before any name. `missing` is the one
 * problem shape (a hook script the config names and the disk lacks, or the Codex file over its
 * cap); `split` is a skill or subagent whose twin differs; `empty` is a file with nothing in it;
 * `slot` stands alone in a category with no items, so the cell keeps its shape.
 */
export type FileMarkKind = 'filled' | 'empty' | 'missing' | 'split' | 'slot';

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
export function fileMarkKind(item: MarkedItem, problemKeys: ReadonlySet<string>): Exclude<FileMarkKind, 'slot'> {
  if (item.hookStatus === 'missing' || problemKeys.has(item.key)) return 'missing';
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
  problemKeys: ReadonlySet<string>,
  count: number = items.length,
): FileMarks {
  const total = Math.max(count, items.length);
  if (total === 0) return { marks: ['slot'], overflow: 0 };
  const kinds = items.map((item) => fileMarkKind(item, problemKeys));
  for (let extra = items.length; extra < total; extra += 1) kinds.push('filled');
  const ordered = [...kinds.filter((kind) => kind === 'missing'), ...kinds.filter((kind) => kind !== 'missing')];
  return {
    marks: ordered.slice(0, FILE_MARKS_MAX),
    overflow: Math.max(0, total - FILE_MARKS_MAX),
  };
}
