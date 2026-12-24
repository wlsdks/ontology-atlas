import { expect, it, vi } from 'vitest';

import { invokeOf, type OperationFakes } from '@/tests/helpers/fake-operations';
import { asReplies } from '@/tests/helpers/late-read';

it('answers as Rust does: an output resolves, a refusal rejects, and a command nobody faked is told', async () => {
  const refused = { code: 'vault-missing', class: 'outside', retry: { kind: 'ask' } } as const;
  const invoke = invokeOf({ work_status_fingerprint: ({ repositoryPath }) => `of ${repositoryPath}`, vault_sent_log: () => ({ refused }) });
  await expect(invoke('work_status_fingerprint', { repositoryPath: '/shop' })).resolves.toBe('of /shop');
  await expect(invoke('vault_sent_log', { vaultPath: '/shop' })).rejects.toBe(refused);
  await expect(invoke('vault_activity_log', { vaultPath: '/shop' })).rejects.toThrow('unstubbed native command: vault_activity_log');
});

it('compiles no answer Rust cannot give', () => {
  const wrong: OperationFakes[] = [
    // @ts-expect-error a misspelt name
    { work_status_fingerprnt: () => 'v1' },
    // @ts-expect-error a part of the output
    { work_status_read: () => ({ status: 'ready', worktrees: [] }) },
    // @ts-expect-error a value outside a closed set
    { work_status_agent_sessions: () => ({ status: 'fine', readSerial: 1 }) },
    // @ts-expect-error the refusal of another operation
    { vault_activity_log: () => ({ refused: { code: 'sent-log-changed', class: 'changed', retry: { kind: 'never' } } }) },
  ];
  expect(wrong).toHaveLength(4);
  // @ts-expect-error a wrapper's read faked by a mock that could answer anything
  asReplies({ readLoad: vi.fn() });
  // @ts-expect-error a part of what the wrapper gives
  asReplies({ readLoad: async () => ({ status: 'read' }) });
});
