import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { takeChange } from '../../../src/features/acp-session/model/held/held-conversation';
import type { Change, View } from '../../../src/shared/contract/conversations';

/** Random plays of the engine, with what Rust folded each to (`turn-engine`, `the_page_is_held_to_the_same_fold`). */
const GOLDEN = 'src-tauri/crates/turn-engine/tests/goldens/fold.jsonl';

it('folds the changes of a conversation to the view Rust folds them to', () => {
  const plays = readFileSync(GOLDEN, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { from: View; changes: Change[]; shown: View });
  expect(plays.length).toBeGreaterThan(1);
  const seen = new Set(plays.flatMap(({ changes }) => changes.map((change) => change.kind)));
  expect([...seen].sort()).toEqual(['applied-unasked', 'card-closed', 'card-opened', 'commands', 'last-turn', 'mode', 'model', 'offers', 'past', 'phase', 'plan', 'row', 'session', 'usage', 'waits-for']);
  for (const { from, changes, shown } of plays) {
    for (const change of changes) takeChange(from, change);
    expect(from).toEqual(shown);
  }
});
