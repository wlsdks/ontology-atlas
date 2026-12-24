import { describe, expect, it, vi } from 'vitest';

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

function writeIn(vaultRoot: string, userRequest: string, tool = 'patch_concept', rawInput?: Record<string, unknown>) {
  const request: AcpPermissionRequest = {
    requestId: 0,
    sessionId: 's-1',
    title: 'Update a concept',
    toolCallId: 't-1',
    toolName: `mcp__atlas-vault__${tool}`,
    toolKind: 'edit',
    filePath: `${vaultRoot}/capabilities/checkout.md`,
    rawInput: rawInput ?? { slug: 'capabilities/checkout', body: 'New text', vaultPath: vaultRoot },
    reviewKind: 'ontology-write',
    writerCorrelation: { status: 'verified', server: 'atlas-vault', tool, toolCall: 'structured-mcp', approval: 'structured-mcp' },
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

  it('shortens a path before it cuts the request, so the cut leaves none half read', () => {
    const start = `${'word '.repeat(29)}word`;
    expect(writeIn('/Users/probe-account/dev/shop', `${start} "/opt/client name/till" now`).request).toBe(`${start} "till" now`);
  });

  it('reads only the start of a very long request', () => {
    const reads = vi.spyOn(RegExp.prototype, Symbol.replace);
    try {
      const { request } = writeIn('/Users/probe-account/dev/shop', 'Tidy /Users/probe-account/dev/shop now. '.repeat(10_000));
      expect(request).toMatch(/^Tidy shop now\. Tidy shop now\. /);
      expect(request).toHaveLength(160);
      expect(Math.max(...reads.mock.calls.map(([text]) => text.length))).toBeLessThanOrEqual(4_000);
    } finally {
      reads.mockRestore();
    }
  });

  it.each([
    ['a changed concept and its fields', 'patch_concept',
      { slug: '/Users/probe-account/dev/shop/capabilities/pay', frontmatter: { '/home/probe-account/x/note': 1, title: 'Pay' } },
      { target: 'shop/capabilities/pay', relation: null, fields: ['note', 'title'] }],
    ['a relation', 'add_relation',
      { from: '/Users/probe-account/dev/shop/a', to: 'C:\\Users\\probe-account\\b', type: 'depends_on' },
      { target: 'shop/a', relation: { from: 'shop/a', to: 'b', type: 'depends_on' }, fields: [] }],
    ['a project', 'connect_project_source',
      { projectSlug: '/Users/probe-account/dev/shop/projects/shop' }, { target: 'shop/projects/shop', fields: [] }],
  ])('shortens a path the agent gave as the name of %s, on the line only', async (_what, tool, rawInput, item) => {
    const { held, root } = folderHolding('');
    const receipt = writeIn('/Users/probe-account/dev/shop', 'Tidy', tool, rawInput);
    expect(receipt.items[0]?.target).toContain('/Users/probe-account');
    const before = structuredClone(receipt);

    await createVaultAcpWorkReceiptStore(root).append(receipt);

    expect(receipt).toEqual(before);
    expect(held.text).not.toContain('probe-account');
    expect(parseAcpWorkReceipts(held.text)[0]?.items[0]).toMatchObject(item);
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
