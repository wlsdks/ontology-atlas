import { workReceipt } from '@/features/agent-talk/model/work-receipts/work-receipt';
import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';

/** The one write the meaning-decision tests are about: turn `user-1`, request 7, call `tool-1` in `/vault`. */
const WRITE = { slug: 'capabilities/refund', expected_mtime: 10, frontmatter: { description: 'New rule' } };

/**
 * The receipt a session gives for that write once it ended with `result`, built by the session's own
 * builder, so a word the builder does not use cannot stand in a test of who reads the receipt.
 */
export function sessionWorkReceipt(result: AgentWorkReceipt['result'] = 'completed'): AgentWorkReceipt {
  const built = workReceipt({
    request: {
      requestId: 7, sessionId: 'session-1', title: 'patch_concept', toolCallId: 'tool-1', toolName: 'mcp__ontology-atlas__patch_concept',
      toolKind: 'other', filePath: null, rawInput: WRITE, reviewKind: 'ontology-write', options: [],
      writerCorrelation: { status: 'verified', server: 'ontology-atlas', tool: 'patch_concept', toolCall: 'structured-mcp', approval: 'structured-mcp' },
    },
    sessionId: 'session-1', runtimeId: 'codex-acp', userRequest: 'Change refund policy',
    origin: {
      sessionGeneration: 3, task: null, taskBaseline: null,
      turn: { sessionId: 'session-1', vaultRoot: '/vault', userEventId: 'user-1', text: 'Change refund policy' },
    },
    decision: result === 'not-run' ? 'rejected' : 'allowed', result: result === 'not-run' ? 'not-run' : 'pending',
    at: '2026-09-14T08:00:00.000Z', appliedWithoutReview: false,
  });
  if (result === 'not-run' || result === 'pending') return built;
  return { ...built, result, updatedAt: '2026-09-14T08:01:00.000Z', writerCorrelation: { ...built.writerCorrelation!, terminal: result } };
}
