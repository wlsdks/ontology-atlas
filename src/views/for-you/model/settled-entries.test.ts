import { expect, it } from 'vitest';

import type { SettledAnswer } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import { settledEntries } from './settled-entries';

const answer = (line: number, date: string): SettledAnswer => ({ slug: 'capabilities/refund', line, text: 'Yes.', stamp: `(a person's answer, ${date})`, date, name: 'Refund', domain: null });

it('lists answers and decided proposals together, the newest first, and no more than the page holds', () => {
  const dismissed = [{ kind: 'overlap' as const, mode: 'notNow' as const, atMs: new Date('2026-12-27T12:00:00').getTime(), bar: null }];
  const ledger = { kept: [], dismissed, checkedAtMs: null, memoryPath: null, keepOffered: false };
  expect(settledEntries([answer(3, '2026-12-28'), answer(9, '2026-12-01')], ledger).map((entry) => entry.key)).toEqual(['answer:capabilities/refund:3', 'notNow:overlap', 'answer:capabilities/refund:9']);
  expect(settledEntries(Array.from({ length: 12 }, (_, line) => answer(line, '2026-12-01')), null)).toHaveLength(8);
});
