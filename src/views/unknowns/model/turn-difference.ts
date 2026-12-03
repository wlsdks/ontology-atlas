import type { RecordedUnknown, UnknownState } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from './settle-batch';

/** What became of the lines one turn was sent; the four parts always add up to `sent`. */
export interface TurnDifference {
  sent: number;
  gone: number;
  asked: number;
  run: number;
  same: number;
}

/** A multiset of `slug + statement` for the rows in one state; O(rows). */
function statementsIn(rows: readonly RecordedUnknown[], state: UnknownState): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.state !== state) continue;
    const key = statementKey(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/** Takes one from the multiset when the key is there; whether it was. */
function take(counts: Map<string, number>, key: string): boolean {
  const left = counts.get(key) ?? 0;
  if (left === 0) return false;
  counts.set(key, left - 1);
  return true;
}

/** Rows in `state` in the sent documents that the read before the turn did not hold. */
function newRowsIn(
  before: readonly RecordedUnknown[],
  after: readonly RecordedUnknown[],
  documents: ReadonlySet<string>,
  state: UnknownState,
): number {
  const earlier = statementsIn(before, state);
  let added = 0;
  for (const row of after) {
    if (row.state !== state || !documents.has(row.slug)) continue;
    if (!take(earlier, statementKey(row))) added += 1;
  }
  return added;
}

/**
 * The after-turn sentence's figures, from the reads before and after alone, so an edit a person
 * made while the turn ran counts with the agent's: the sentence reports the folder.
 */
export function turnDifference(
  sent: readonly RecordedUnknown[],
  before: readonly RecordedUnknown[],
  after: readonly RecordedUnknown[],
): TurnDifference {
  const same = sentRowsUnchanged(sent, after).length;
  const replaced = sent.length - same;
  const documents = new Set(sent.map((row) => row.slug));
  const asked = Math.min(replaced, newRowsIn(before, after, documents, 'question'));
  const run = Math.min(replaced - asked, newRowsIn(before, after, documents, 'needsRun'));
  return { sent: sent.length, gone: replaced - asked - run, asked, run, same };
}

/** The sent rows the read after the turn still holds as Not read yet, word for word. */
export function sentRowsUnchanged(sent: readonly RecordedUnknown[], after: readonly RecordedUnknown[]): RecordedUnknown[] {
  const stillUnread = statementsIn(after, 'unread');
  return sent.filter((row) => take(stillUnread, statementKey(row)));
}
