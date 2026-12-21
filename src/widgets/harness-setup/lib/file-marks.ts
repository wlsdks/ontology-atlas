import type { SetupItem, SetupProblem } from '../model/harness-setup';

/**
 * One mark per item in a Setup cell: what a person reads before any name. The problem shape is one
 * diamond named by its kind: `missing` is a hook script the config names and the disk lacks, `over`
 * the Codex file past its size cap. `split` is a skill or subagent whose twin differs; `empty` is a
 * file with nothing in it.
 */
export type FileMarkKind = 'filled' | 'empty' | 'missing' | 'over' | 'split';

/** Each item that holds a problem, by its key, with the problem's kind. */
export type ProblemKinds = ReadonlyMap<string, SetupProblem['kind']>;

type MarkedItem = Pick<SetupItem, 'key' | 'hasContent' | 'bytes' | 'hookStatus' | 'differsFrom'>;

/**
 * A command or a `package.json` script has no file and no byte count, so it is never `empty`; a
 * file is empty when the scan read none of it or it has no bytes.
 */
export function fileMarkKind(item: MarkedItem, problemKinds: ProblemKinds): FileMarkKind {
  const problem = problemKinds.get(item.key);
  if (item.hookStatus === 'missing' || problem === 'hook-missing') return 'missing';
  if (problem === 'codex-cap') return 'over';
  if (item.differsFrom) return 'split';
  if (item.bytes === 0 || (item.bytes !== null && !item.hasContent)) return 'empty';
  return 'filled';
}
