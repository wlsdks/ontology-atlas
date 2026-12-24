import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { askedBlocks, questionsChecklist } from './questions-checklist';
import { listBlocks } from './unknown-figures';

const row = (slug: string, line: number | null, state: RecordedUnknown['state'], statement: string): RecordedUnknown =>
  ({ slug, line, state, statement, paths: [] });

describe('questionsChecklist', () => {
  it('lists only what a person answers or decides, questions first, as task items under each concept title', () => {
    const rows = [
      row('capabilities/sync', null, 'raised', ''),
      row('capabilities/sync', 8, 'question', 'Does B2B split across warehouses?'),
      row('capabilities/sync', 9, 'unread', 'Not traced.'),
      row('domains/order', 3, 'needsRun', 'Run the import.'),
      row('domains/order', 4, 'question', 'Who approves a refund?'),
    ];
    const titles: Record<string, string> = { 'capabilities/sync': 'Sync', 'domains/order': 'Order' };
    expect(questionsChecklist(askedBlocks(listBlocks(rows)), (slug) => titles[slug]!, 'Reserved for a person.')).toBe(
      '## Order\n\n- [ ] Who approves a refund?\n\n## Sync\n\n- [ ] Reserved for a person.\n- [ ] Does B2B split across warehouses?',
    );
  });
});
