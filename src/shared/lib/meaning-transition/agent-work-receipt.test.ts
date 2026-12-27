import { describe, expect, it, vi } from 'vitest';

import {
  createVaultAgentWorkReceiptStore,
  type AgentWorkReceipt,
} from './agent-work-receipt';

function receipt(overrides: Partial<AgentWorkReceipt> = {}): AgentWorkReceipt {
  return {
    v: 1,
    id: 'session-1:tool-1',
    at: '2026-08-22T04:00:00.000Z',
    updatedAt: '2026-08-22T04:00:00.000Z',
    agent: 'claude-acp',
    request: '관계를 정리해줘',
    tool: 'add_relations',
    decision: 'allowed',
    result: 'pending',
    items: [
      {
        target: 'capabilities/a',
        operation: 'relate',
        relation: { from: 'capabilities/a', type: 'relates', to: 'domains/b' },
        fields: [],
      },
    ],
    ...overrides,
  };
}

describe('agent work receipts', () => {
  it('keeps identity bounded and does not serialize task baselines or raw bodies', () => {
    const value = receipt({
      origin: { vaultId: '/vault', sessionGeneration: 2, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1' },
      writerCorrelation: { status: 'verified', server: 'atlas-vault', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp', terminal: 'pending' },
    });
    const encoded = JSON.stringify(value);
    expect(encoded).not.toContain('taskBaseline');
    expect(encoded).not.toContain('rawInput');
    expect(encoded).not.toContain('codeVerification');
  });

  it('refuses to append when the receipts cannot be read, instead of writing over them', async () => {
    // Bytes that are not UTF-8: the file is there but its text cannot be read whole.
    const createWritable = vi.fn();
    const file = { name: 'acp-work.jsonl', getFile: async () => ({ lastModified: 1, arrayBuffer: async () => Uint8Array.from([0x7b, 0xb0, 0x0a]).buffer }), createWritable };
    const sidecar = { getFileHandle: async () => file };
    const root = { getDirectoryHandle: async () => sidecar } as unknown as FileSystemDirectoryHandle;
    await expect(createVaultAgentWorkReceiptStore(root).append(receipt())).rejects.toMatchObject({ code: 'not-utf8' });
    expect(createWritable).not.toHaveBeenCalled();
  });

  it('keeps every line of a newer Atlas past its own cap', async () => {
    const newer = '{"v":2,"id":"later"}';
    const own = Array.from({ length: 260 }, (_, index) => JSON.stringify(receipt({ id: `r${index}` })));
    let text = [newer, ...own, newer].join('\n');
    const file = {
      name: 'acp-work.jsonl',
      getFile: async () => new File([text], 'acp-work.jsonl'),
      createWritable: async () => ({ write: async (chunk: string) => { text = chunk; }, close: async () => undefined }),
    };
    const root = { getDirectoryHandle: async () => ({ getFileHandle: async () => file }) } as unknown as FileSystemDirectoryHandle;
    // The format stands first in a line whatever the order of the receipt's own fields.
    const { v, ...rest } = receipt({ id: 'last' });
    await createVaultAgentWorkReceiptStore(root).append({ ...rest, v });

    const lines = text.trimEnd().split('\n');
    expect(lines.filter((line) => line === newer)).toHaveLength(2);
    expect(lines).toHaveLength(202);
    expect(lines.at(-1)).toMatch(/^\{"v":1,"id":"last"/);
  });

  it('serializes concurrent snapshots in call order instead of losing the result', async () => {
    let text = '';
    let releaseFirst: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let writes = 0;
    const fileHandle = {
      getFile: vi.fn(async () => new File([text], 'receipts')),
      createWritable: vi.fn(async () => {
        let next = '';
        return {
          write: async (chunk: string) => {
            writes += 1;
            if (writes === 1) await firstGate;
            next += chunk;
          },
          close: async () => { text = next; },
        };
      }),
    };
    const root = {
      getDirectoryHandle: vi.fn(async () => ({
        getFileHandle: vi.fn(async () => fileHandle),
      })),
    } as unknown as FileSystemDirectoryHandle;
    const store = createVaultAgentWorkReceiptStore(root);
    const pending = store.append(receipt());
    await vi.waitFor(() => expect(writes).toBe(1));
    const completed = store.append(receipt({
      updatedAt: '2026-08-22T04:00:02.000Z',
      result: 'completed',
    }));
    releaseFirst();
    await Promise.all([pending, completed]);

    expect(text.trimEnd().split('\n').map((line) => (JSON.parse(line) as AgentWorkReceipt).result)).toEqual(['pending', 'completed']);
  });
});
