import { describe, expect, it } from 'vitest';

import { createVaultAcpWorkReceiptStore, parseAcpWorkReceipts } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpPermissionRequest } from '../permissions/permission-request';
import { workReceipt } from './work-receipt';

/** A folder that keeps `text` as its receipt file. */
function folderHolding(text: string) {
  const held = { text };
  const file = {
    name: 'acp-work.jsonl',
    getFile: async () => new File([held.text], 'acp-work.jsonl'),
    createWritable: async () => {
      let next = '';
      return { write: async (chunk: string) => { next += chunk; }, close: async () => { held.text = next; } };
    },
  };
  const root = { getDirectoryHandle: async () => ({ getFileHandle: async () => file }) } as unknown as FileSystemDirectoryHandle;
  return { held, root };
}

function writeIn(vaultRoot: string, userRequest: string) {
  const request: AcpPermissionRequest = {
    requestId: 0,
    sessionId: 's-1',
    title: 'Update a concept',
    toolCallId: 't-1',
    toolName: 'mcp__atlas-vault__patch_concept',
    toolKind: 'edit',
    filePath: `${vaultRoot}/capabilities/checkout.md`,
    rawInput: { slug: 'capabilities/checkout', body: 'New text', vaultPath: vaultRoot },
    reviewKind: 'ontology-write',
    writerCorrelation: { status: 'verified', server: 'atlas-vault', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp' },
    options: [],
  };
  return workReceipt({
    request,
    sessionId: 's-1',
    runtimeId: 'claude-acp',
    userRequest,
    origin: { sessionGeneration: 1, turn: { sessionId: 's-1', vaultRoot, userEventId: 'u-1', text: userRequest }, task: null, taskBaseline: null },
    decision: 'allowed',
    result: 'pending',
    at: '2026-12-24T04:00:00.000Z',
    appliedWithoutReview: false,
  });
}

describe('the receipt line in the folder', () => {
  it.each([
    ['macOS', '/Users/probe-account/dev/shop'],
    ['Linux', '/home/probe-account/dev/shop'],
    ['Windows', 'C:\\Users\\probe-account\\dev\\shop'],
  ])('names neither the folder path nor the home folder: %s', async (_system, vaultRoot) => {
    const { held, root } = folderHolding('');
    const receipt = writeIn(vaultRoot, `Build a first map of \`${vaultRoot}\` (the vault sits inside it).`);
    // The meaning-transition check compares the folder, so the receipt in memory still names it.
    expect(receipt.origin?.vaultId).toBe(vaultRoot);

    await createVaultAcpWorkReceiptStore(root).append(receipt);

    const line = JSON.parse(held.text) as Record<string, unknown>;
    expect(held.text).not.toContain('probe-account');
    expect(held.text).not.toContain(JSON.stringify(vaultRoot).slice(1, -1));
    expect(held.text).not.toContain('vaultId');
    expect(line.request).toBe('Build a first map of `shop` (the vault sits inside it).');
    expect(parseAcpWorkReceipts(held.text)[0]?.origin).toEqual({
      sessionGeneration: 1, sessionId: 's-1', userEventId: 'u-1', requestId: 0, toolCallId: 't-1',
    });
  });

  it('knows the open folder in a request that names it unquoted, with a space in its path', () => {
    const vaultRoot = '/Users/probe account/my shop';
    expect(writeIn(vaultRoot, `Folder: ${vaultRoot}\nCompile the wiki.`).request).toBe('Folder: my shop Compile the wiki.');
  });

  it('keeps the rows an older app wrote as they are and reads them beside its own', async () => {
    const receipt = writeIn('/Users/probe-account/dev/shop', 'Update checkout');
    const pending = JSON.stringify({ ...receipt, id: 's-1:older', request: 'Written before' });
    const { held, root } = folderHolding(`${pending}\n`);

    await createVaultAcpWorkReceiptStore(root).append({
      ...receipt, updatedAt: '2026-12-24T04:00:01.000Z',
    });

    expect(held.text.split('\n')[0]).toBe(pending);
    expect(held.text.split('\n')[1]).not.toContain('probe-account');
    expect(parseAcpWorkReceipts(held.text).map(({ id, origin }) => [id, origin && 'vaultId' in origin])).toEqual([
      ['s-1:older', false],
      ['s-1:t-1', false],
    ]);
  });

  it('closes a write an older app left pending, though only the first of its two rows names the folder', async () => {
    const receipt = writeIn('/Users/probe-account/dev/shop', 'Update checkout');
    const { held, root } = folderHolding(`${JSON.stringify(receipt)}\n`);

    await createVaultAcpWorkReceiptStore(root).append({
      ...receipt,
      updatedAt: '2026-12-24T04:00:01.000Z',
      result: 'completed',
      writerCorrelation: { ...receipt.writerCorrelation!, terminal: 'completed' },
    });

    expect(parseAcpWorkReceipts(held.text).map(({ result }) => result)).toEqual(['completed']);
  });
});
