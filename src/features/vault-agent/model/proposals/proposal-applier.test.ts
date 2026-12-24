// The consent contract: **cancel means zero files changed. A conflict means zero files changed.**
import { describe, expect, it, vi } from 'vitest';

import { applyProposal, type VaultWritePort } from './proposal-applier';
import type { AgentProposal } from '../turn-view';

function proposal(overrides: Partial<AgentProposal> = {}): AgentProposal {
  return {
    id: 'p1',
    changes: [
      {
        id: 'c1',
        summary: '고치기 capabilities/payment.md',
        expectedMtime: 100,
        files: [
          {
            path: 'capabilities/payment.md',
            kind: 'modify',
            before: '---\nkind: capability\n---\n\n결제\n',
            after: '---\nkind: capability\ndependencies: [refund]\n---\n\n결제\n',
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makePort(overrides: Partial<VaultWritePort> = {}): VaultWritePort {
  return {
    createDoc: vi.fn(async () => {}),
    saveDoc: vi.fn(async () => {}),
    currentMtime: vi.fn(() => 100),
    refresh: vi.fn(async () => {}),
    ...overrides,
  };
}

describe('proposal-applier', () => {
  it('writes the exact string the card rendered', async () => {
    const port = makePort();
    const result = await applyProposal(proposal(), port);
    expect(result.status).toBe('applied');
    expect(port.saveDoc).toHaveBeenCalledWith(
      'capabilities/payment',
      '---\nkind: capability\ndependencies: [refund]\n---\n\n결제\n',
      { expectedText: '---\nkind: capability\n---\n\n결제\n' },
    );
  });

  it('stops with zero files changed when a person edited the file after the proposal', async () => {
    // Overwriting quietly makes a sentence a person just wrote disappear without a trace.
    const port = makePort({ currentMtime: vi.fn(() => 999) });
    const result = await applyProposal(proposal(), port);
    expect(result).toEqual({
      status: 'conflict',
      conflictedPaths: ['capabilities/payment.md'],
    });
    expect(port.saveDoc).not.toHaveBeenCalled();
    expect(port.refresh).not.toHaveBeenCalled();
  });

  it('writes nothing when any one of several changes conflicts', async () => {
    // A half-applied state is the hardest state to undo.
    const port = makePort({
      currentMtime: vi.fn((slug: string) => (slug.includes('refund') ? 999 : 100)),
    });
    const target = proposal();
    target.changes.push({
      id: 'c2',
      summary: '고치기 capabilities/refund.md',
      expectedMtime: 100,
      files: [
        {
          path: 'capabilities/refund.md',
          kind: 'modify',
          before: 'a',
          after: 'b',
        },
      ],
    });
    const result = await applyProposal(target, port);
    expect(result.status).toBe('conflict');
    expect(port.saveDoc).not.toHaveBeenCalled();
  });

  it('does not invent a conflict in a vault without mtimes', async () => {
    const port = makePort({ currentMtime: vi.fn(() => undefined) });
    const result = await applyProposal(proposal(), port);
    expect(result.status).toBe('applied');
  });

  it('routes a new file to createDoc', async () => {
    const port = makePort();
    const target = proposal({
      changes: [
        {
          id: 'c1',
          summary: '만들기 elements/refund-api.md',
          files: [
            { path: 'elements/refund-api.md', kind: 'create', before: null, after: '# x' },
          ],
        },
      ],
    });
    await applyProposal(target, port);
    expect(port.createDoc).toHaveBeenCalledWith('elements/refund-api', '# x');
    expect(port.saveDoc).not.toHaveBeenCalled();
  });

  it('reports the saved prefix and refreshes after a later write fails', async () => {
    const target = proposal();
    target.changes[0].files.push(
      { path: 'elements/new.md', kind: 'create', before: null, after: 'new' },
      { path: 'elements/later.md', kind: 'create', before: null, after: 'later' },
    );
    const order: string[] = [];
    const port = makePort({
      saveDoc: vi.fn(async (slug) => { order.push(slug); }),
      createDoc: vi.fn(async () => { throw new Error('disk full'); }),
      refresh: vi.fn(async () => { order.push('refresh'); }),
    });
    const result = await applyProposal(target, port);
    expect(result).toEqual({
      status: 'failed', error: new Error('disk full'),
      writtenPaths: ['capabilities/payment.md'],
    });
    expect(order).toEqual(['capabilities/payment', 'refresh']);
    expect(port.createDoc).toHaveBeenCalledTimes(1);
  });

  it('preserves the write error and saved paths when recovery refresh also fails', async () => {
    const target = proposal();
    target.changes[0].files.push({ path: 'elements/new.md', kind: 'create', before: null, after: 'new' });
    const port = makePort({
      createDoc: vi.fn(async () => { throw new Error('disk full'); }),
      refresh: vi.fn(async () => { throw new Error('reload failed'); }),
    });
    await expect(applyProposal(target, port)).resolves.toEqual({
      status: 'failed', error: new Error('disk full'), refreshError: new Error('reload failed'),
      writtenPaths: ['capabilities/payment.md'],
    });
  });

  it('reports saved files instead of rejecting when the final refresh fails', async () => {
    const port = makePort({ refresh: vi.fn(async () => { throw new Error('reload failed'); }) });
    await expect(applyProposal(proposal(), port)).resolves.toEqual({
      status: 'failed', error: new Error('reload failed'),
      writtenPaths: ['capabilities/payment.md'],
    });
    expect(port.saveDoc).toHaveBeenCalledTimes(1);
  });

  it('reports no confirmed writes and attempts refresh when the first writer fails', async () => {
    const port = makePort({ saveDoc: vi.fn(async () => { throw new Error('permission denied'); }) });
    const result = await applyProposal(proposal(), port);
    expect(result).toEqual({ status: 'failed', error: new Error('permission denied'), writtenPaths: [] });
    expect(port.refresh).toHaveBeenCalledTimes(1);
  });

  it('a vault-only agent cannot sign and apply project competency qualification itself', async () => {
    const port = makePort();
    const target = proposal({
      changes: [
        {
          id: 'c1',
          summary: '고치기 sample-product.md',
          expectedMtime: 100,
          files: [
            {
              path: 'sample-product.md',
              kind: 'modify',
              before: '---\nkind: project\n---\n\n# Sample\n',
              after: [
                '---',
                'kind: project',
                '---',
                '',
                '# Sample',
                '',
                '## Competency answers',
                '',
                '### abilities — answered',
                '',
                'Only one domain is covered.',
              ].join('\n'),
            },
          ],
        },
      ],
    });

    const result = await applyProposal(target, port);

    expect(result).toEqual({
      status: 'failed',
      error: 'Source-backed competency qualification must be created through the MCP builder.',
      writtenPaths: [],
    });
    expect(port.saveDoc).not.toHaveBeenCalled();
    expect(port.refresh).not.toHaveBeenCalled();
  });
});
