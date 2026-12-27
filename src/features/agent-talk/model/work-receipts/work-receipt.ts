import { buildOntologyChangeSet } from '@/entities/knowledge-graph';
import { cutText } from '@/shared/lib/cut-text';
import {
  type AgentWorkDecision,
  type AgentWorkReceipt,
  type AgentWorkResult,
} from '@/shared/lib/meaning-transition/agent-work-receipt';
import { textWithoutPaths } from '@/shared/lib/meaning-transition/text-without-paths';

import type { TalkPermissionRequest } from '../permissions/permission-request';
import type { PendingPermission } from '../permissions/ask-permission';

const RECEIPT_REQUEST_LIMIT = 160;
/** What is read of a request for that line: paths shorten well above the cut, and a long paste costs no more. */
const RECEIPT_REQUEST_READ = 4_000;

function receiptRequestSummary(value: string | null, vaultRoot: string | null): string {
  // Before the cut, or a path the limit cuts through would no longer be known whole.
  const oneLine = textWithoutPaths(cutText(value ?? '', RECEIPT_REQUEST_READ), vaultRoot).replace(/\s+/g, ' ').trim();
  return oneLine ? cutText(oneLine, RECEIPT_REQUEST_LIMIT) : 'Ontology write request';
}

export function workReceipt({
  request,
  sessionId,
  runtimeId,
  userRequest,
  origin,
  decision,
  result,
  at,
  appliedWithoutReview,
}: {
  request: TalkPermissionRequest;
  sessionId: string | null;
  runtimeId: string;
  userRequest: string | null;
  origin: PendingPermission['origin'];
  decision: AgentWorkDecision;
  result: AgentWorkResult;
  at: string;
  /** No card was shown: the write rules answered, and nobody is named as having approved it. */
  appliedWithoutReview: boolean;
}): AgentWorkReceipt {
  const changeSet = buildOntologyChangeSet(request.toolName ?? 'ontology-write', request.rawInput);
  const toolCallId = request.toolCallId ?? `${changeSet.toolName}:${at}`;
  const explicitOrigin = origin?.turn
    && origin.turn.vaultRoot
    && request.sessionId === origin.turn.sessionId
    && request.requestId !== undefined && request.requestId !== null
    && request.toolCallId
      ? {
          vaultId: origin.turn.vaultRoot,
          sessionGeneration: origin.sessionGeneration,
          sessionId: origin.turn.sessionId,
          userEventId: origin.turn.userEventId,
          requestId: request.requestId,
          toolCallId: request.toolCallId,
        }
      : null;
  return {
    v: 1,
    id: `${sessionId ?? 'session'}:${toolCallId}`,
    at,
    updatedAt: at,
    agent: runtimeId,
    request: receiptRequestSummary(userRequest, origin?.turn?.vaultRoot ?? null),
    tool: changeSet.toolName,
    decision,
    result,
    items: changeSet.items.map((item) => ({
      target: item.target,
      operation: changeSet.operation,
      relation: item.relation
        ? { from: item.relation.from, type: item.relation.type, to: item.relation.to }
        : null,
      fields: item.fields.map((field) => field.key),
    })),
    ...(explicitOrigin ? { origin: explicitOrigin } : {}),
    ...(explicitOrigin && request.writerCorrelation ? {
      writerCorrelation: { ...request.writerCorrelation, terminal: decision === 'allowed' ? 'pending' as const : 'not-observed' as const },
    } : {}),
    ...(appliedWithoutReview ? { appliedWithoutReview: true as const } : {}),
  };
}

/** The record of an allowed write once it ended. Rust reads one only where both say the same end. */
export function endedReceipt(receipt: AgentWorkReceipt, result: 'completed' | 'failed' | 'cancelled'): AgentWorkReceipt {
  return {
    ...receipt,
    updatedAt: new Date().toISOString(),
    result,
    ...(receipt.writerCorrelation ? { writerCorrelation: { ...receipt.writerCorrelation, terminal: result } } : {}),
  };
}
