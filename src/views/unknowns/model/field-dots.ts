import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from './settle-batch';
import { unknownKey } from './unknown-figures';

/** How one dot is drawn: the next turn's input, in flight, set aside by the last turn, or waiting. */
export type DotState = 'batch' | 'flying' | 'aside' | 'waiting';

/** The sets a dot's state is read from; each is rebuilt only when what it holds changes. */
export interface FieldDots {
  /** The next turn's lines by `unknownKey`, or `null` while the batch is not shown. */
  batch: ReadonlySet<string> | null;
  /** The running turn's lines by `unknownKey`. */
  flying: ReadonlySet<string>;
  /** Lines the last turns left unchanged, by `statementKey`. */
  aside: ReadonlySet<string>;
}

export function dotState(line: RecordedUnknown, dots: FieldDots): DotState {
  const key = unknownKey(line);
  if (dots.flying.has(key)) return 'flying';
  if (dots.batch?.has(key)) return 'batch';
  return dots.aside.has(statementKey(line)) ? 'aside' : 'waiting';
}

/**
 * How many Not read yet lines are in each dot state, for the field's key: every line counts, the
 * ones past the field's drawing budget too. O(rows).
 */
export function dotCounts(rows: readonly RecordedUnknown[], dots: FieldDots): Record<DotState, number> {
  const counts: Record<DotState, number> = { batch: 0, flying: 0, aside: 0, waiting: 0 };
  for (const row of rows) if (row.state === 'unread') counts[dotState(row, dots)] += 1;
  return counts;
}
