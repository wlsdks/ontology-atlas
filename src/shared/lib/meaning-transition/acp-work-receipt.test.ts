import { describe, expect, it, vi } from 'vitest';

import {
  createVaultAcpWorkReceiptStore,
  parseAcpWorkReceipts,
  readAcpWork,
  type AcpWorkReceipt,
} from './acp-work-receipt';

function receipt(overrides: Partial<AcpWorkReceipt> = {}): AcpWorkReceipt {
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

describe('ACP work receipts', () => {
  it('reads legacy receipts but never treats a malformed new identity as legacy correlation', () => {
    expect(parseAcpWorkReceipts(JSON.stringify(receipt()))[0]).not.toHaveProperty('origin');
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ origin: {
      vaultId: '/vault', sessionGeneration: -1, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1',
    } })))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify({ ...receipt(), writerCorrelation: { status: 'verified', server: '', tool: 'patch_concept' } }))).toEqual([]);
  });

  it('rejects impossible permission, result, and structured terminal combinations', () => {
    const explicitOrigin = { vaultId: '/vault', sessionGeneration: 2, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1' };
    const correlated = { status: 'verified' as const, server: 'atlas-vault', tool: 'patch_concept',
      toolCall: 'structured-mcp' as const, approval: 'structured-mcp' as const, terminal: 'pending' as const };
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ decision: 'rejected', result: 'completed' })))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ decision: 'allowed', result: 'not-run' })))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ writerCorrelation: correlated })))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ origin: explicitOrigin,
      result: 'completed', writerCorrelation: correlated })))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ origin: explicitOrigin,
      result: 'completed', writerCorrelation: { ...correlated, terminal: 'completed' } })))).toHaveLength(1);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ origin: explicitOrigin, decision: 'rejected', result: 'not-run',
      writerCorrelation: { ...correlated, terminal: 'not-observed' } })))).toHaveLength(1);
  });

  it('marks a write applied without review, names no approver, and refuses the mark when malformed or on a rejection', () => {
    const [applied] = parseAcpWorkReceipts(JSON.stringify(receipt({ appliedWithoutReview: true })));
    expect(applied?.appliedWithoutReview).toBe(true);
    expect(applied).not.toHaveProperty('approvedBy');
    expect(parseAcpWorkReceipts(JSON.stringify({ ...receipt(), appliedWithoutReview: false }))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify(receipt({ decision: 'rejected', result: 'not-run', appliedWithoutReview: true })))).toEqual([]);
  });

  it('reads a row written before 2026-11-29 as applied without review, and drops its approver', () => {
    const [legacy] = parseAcpWorkReceipts(JSON.stringify({ ...receipt(), approvedBy: 'auto-approve' }));
    expect(legacy?.appliedWithoutReview).toBe(true);
    expect(legacy).not.toHaveProperty('approvedBy');
    expect(parseAcpWorkReceipts(JSON.stringify({ ...receipt(), approvedBy: 'person' }))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify({ ...receipt(), approvedBy: null }))).toEqual([]);
    expect(parseAcpWorkReceipts(JSON.stringify({ ...receipt({ decision: 'rejected', result: 'not-run' }), approvedBy: 'auto-approve' }))).toEqual([]);
  });

  it.each([0, 42, '', 'request-1'])('preserves typed numeric and string request ids, including zero and empty string (%j)', (requestId) => {
    const origin = { vaultId: '/vault', sessionGeneration: 2, sessionId: 's-1', userEventId: 'u-1', requestId, toolCallId: 't-1' };
    const parsed = parseAcpWorkReceipts(JSON.stringify(receipt({ origin })))[0]!;
    expect(parsed.origin?.requestId).toBe(requestId);
    expect(typeof parsed.origin?.requestId).toBe(typeof requestId);
  });

  it('reads an origin with or without the folder, never carries it on, and refuses a malformed one', () => {
    const origin = { sessionGeneration: 2, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1' };
    const read = (value: object) => parseAcpWorkReceipts(JSON.stringify({ ...receipt(), origin: value }));
    expect(read(origin)[0]?.origin).toEqual(origin);
    expect(read({ vaultId: '/vault', ...origin })[0]?.origin).toEqual(origin);
    for (const vaultId of ['', ' ', null, 7]) expect(read({ vaultId, ...origin })).toEqual([]);
  });

  it('reads only the fields a receipt has, so a body somebody added to a row goes no further', () => {
    const origin = { sessionGeneration: 2, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1' };
    const writerCorrelation = { status: 'verified', server: 'atlas-vault', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp', terminal: 'pending' } as const;
    const known = receipt({ origin: { vaultId: '/vault', ...origin }, writerCorrelation });
    const row = {
      ...known,
      taskBaseline: 'a note body',
      rawInput: { body: 'a note body' },
      origin: { vaultId: '/vault', ...origin, codeVerification: 'a note body' },
      writerCorrelation: { ...writerCorrelation, rawInput: 'a note body' },
      items: known.items.map((item) => ({ ...item, value: 'a note body' })),
    };
    expect(parseAcpWorkReceipts(JSON.stringify(row))).toEqual([{ ...known, origin }]);
  });

  it('does not merge the same derived id across explicit session identities', () => {
    const first = receipt({ origin: { vaultId: '/vault', sessionGeneration: 1, sessionId: 's-1', userEventId: 'u-1', requestId: 1, toolCallId: 'same' } });
    const second = receipt({ origin: { vaultId: '/vault', sessionGeneration: 2, sessionId: 's-2', userEventId: 'u-2', requestId: 1, toolCallId: 'same' }, updatedAt: '2026-08-22T04:00:01.000Z' });
    expect(parseAcpWorkReceipts(`${JSON.stringify(first)}\n${JSON.stringify(second)}\n`)).toHaveLength(2);
  });
  it('keeps the latest snapshot for each decision and skips malformed lines', () => {
    const raw = [
      JSON.stringify(receipt()),
      '{broken',
      JSON.stringify(receipt({
        updatedAt: '2026-08-22T04:00:02.000Z',
        result: 'completed',
      })),
    ].join('\n');

    expect(parseAcpWorkReceipts(raw)).toEqual([
      receipt({ updatedAt: '2026-08-22T04:00:02.000Z', result: 'completed' }),
    ]);
  });

  it('refuses to append when the receipts cannot be read, instead of writing over them', async () => {
    // Bytes that are not UTF-8: the file is there but its text cannot be read whole.
    const createWritable = vi.fn();
    const file = { name: 'acp-work.jsonl', getFile: async () => ({ lastModified: 1, arrayBuffer: async () => Uint8Array.from([0x7b, 0xb0, 0x0a]).buffer }), createWritable };
    const sidecar = { getFileHandle: async () => file };
    const root = { getDirectoryHandle: async () => sidecar } as unknown as FileSystemDirectoryHandle;
    await expect(createVaultAcpWorkReceiptStore(root).append(receipt())).rejects.toMatchObject({ code: 'not-utf8' });
    expect(createWritable).not.toHaveBeenCalled();
  });

  it('keeps every line of a newer Atlas past its own cap, and counts them', async () => {
    const newer = '{"v":2,"id":"later"}';
    const own = Array.from({ length: 260 }, (_, index) => JSON.stringify(receipt({ id: `r${index}` })));
    let text = [newer, ...own, newer].join('\n');
    const file = {
      name: 'acp-work.jsonl',
      getFile: async () => new File([text], 'acp-work.jsonl'),
      createWritable: async () => ({ write: async (chunk: string) => { text = chunk; }, close: async () => undefined }),
    };
    const root = { getDirectoryHandle: async () => ({ getFileHandle: async () => file }) } as unknown as FileSystemDirectoryHandle;
    await createVaultAcpWorkReceiptStore(root).append(receipt());

    const lines = text.trimEnd().split('\n');
    expect(lines.filter((line) => line === newer)).toHaveLength(2);
    expect(lines).toHaveLength(202);
    expect(readAcpWork(text).newerLines).toBe(2);
    expect(readAcpWork('{broken\n').newerLines).toBe(0);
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
    const store = createVaultAcpWorkReceiptStore(root);
    const pending = store.append(receipt());
    await vi.waitFor(() => expect(writes).toBe(1));
    const completed = store.append(receipt({
      updatedAt: '2026-08-22T04:00:02.000Z',
      result: 'completed',
    }));
    releaseFirst();
    await Promise.all([pending, completed]);

    expect(parseAcpWorkReceipts(text)[0].result).toBe('completed');
  });
});
