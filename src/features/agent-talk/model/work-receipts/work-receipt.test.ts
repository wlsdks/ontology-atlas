import { describe, expect, it } from 'vitest';

import type { TalkPermissionRequest } from '../permissions/permission-request';
import { endedReceipt, workReceipt } from './work-receipt';

describe('workReceipt', () => {
  it('names the fields a write changes and carries none of their text, nor the task baseline', () => {
    const request: TalkPermissionRequest = {
      requestId: 0,
      sessionId: 's-1',
      title: 'Update a concept',
      toolCallId: 't-1',
      toolName: 'mcp__atlas-vault__patch_concept',
      toolKind: 'edit',
      filePath: null,
      rawInput: {
        slug: 'capabilities/checkout',
        frontmatter: { title: 'the new title text' },
        body: 'the new body text',
      },
      reviewKind: 'ontology-write',
      writerCorrelation: {
        status: 'verified',
        server: 'atlas-vault',
        tool: 'patch_concept',
        toolCall: 'structured-mcp',
        approval: 'structured-mcp',
      },
      options: [{ optionId: 'once', kind: 'allow_once', name: 'the option text' }],
    };
    const receipt = workReceipt({
      request,
      sessionId: 's-1',
      runtimeId: 'claude-acp',
      userRequest: 'Rename the checkout concept',
      origin: {
        sessionGeneration: 1,
        turn: { sessionId: 's-1', vaultRoot: '/vault', userEventId: 'u-1', text: 'the whole prompt text' },
        task: { outcome: 'the task outcome text', nonGoals: null, structure: 'unstructured' },
        taskBaseline: null,
      },
      decision: 'allowed',
      result: 'pending',
      at: '2026-08-22T04:00:00.000Z',
      appliedWithoutReview: false,
    });

    expect(receipt.items[0]?.target).toBe('capabilities/checkout');
    expect(receipt.items[0]?.fields).toContain('body');
    expect(receipt.origin).toBeDefined();
    expect(receipt.writerCorrelation).toBeDefined();
    // Rust drops a record whose two words for its end differ.
    expect(endedReceipt(receipt, 'cancelled')).toMatchObject({ result: 'cancelled', writerCorrelation: { terminal: 'cancelled' } });
    const written = JSON.stringify(receipt);
    expect(written).not.toMatch(/the (new title|new body|whole prompt|task outcome|option) text/);
    expect(written).not.toMatch(/rawInput|taskBaseline/);
  });
});
