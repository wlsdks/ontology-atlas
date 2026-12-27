import type { RefObject } from 'react';

import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpPermissionRequest } from '../permissions/permission-request';
import { endedReceipt } from '../work-receipts/work-receipt';
import type { AllowedCalls } from './allowed-calls';

export const TERMINAL_TOOL_STATES: ReadonlySet<string> = new Set(['completed', 'failed', 'cancelled']);

export interface SettledCallTargets {
  onToolSettledRef: RefObject<((toolCallId: string, status: string) => void) | undefined>;
  approvedOntologyWriteRef: RefObject<AcpPermissionRequest | null>;
  approvedReceiptsRef: RefObject<Map<string, { toolCallId: string | null; receipt: AcpWorkReceipt }>>;
  allowedCallsRef: RefObject<AllowedCalls>;
  emitWorkReceipt: (receipt: AcpWorkReceipt) => void;
  setApprovedOntologyWriteTracked: (request: AcpPermissionRequest | null) => void;
}

/** A call of the agent ended: whoever waits for that hears it, and an allowed ontology write's receipt closes. */
export function settleCall({ id, status, isCutOff, sessionId, isOfWriter }: {
  id: string;
  status: string;
  isCutOff: boolean;
  sessionId: string;
  isOfWriter: (receipt: AcpWorkReceipt) => boolean;
}, { onToolSettledRef, approvedOntologyWriteRef, approvedReceiptsRef, allowedCallsRef, emitWorkReceipt, setApprovedOntologyWriteTracked }: SettledCallTargets): void {
  onToolSettledRef.current?.(id, status);
  allowedCallsRef.current.delete(id);
  const approved = [...approvedReceiptsRef.current.values()].find((entry) => entry.toolCallId === id) ?? null;
  const isTracked = approvedOntologyWriteRef.current?.toolCallId === id;
  const isMatched = approved !== null
    && (!approved.receipt.origin || approved.receipt.origin.sessionId === sessionId)
    && (!approved.receipt.writerCorrelation || isOfWriter(approved.receipt));
  if (approved && isMatched) {
    const isFailed = status === 'failed' && !isCutOff;
    emitWorkReceipt(endedReceipt(approved.receipt, status === 'completed' ? 'completed' : isFailed ? 'failed' : 'cancelled'));
    approvedReceiptsRef.current.delete(approved.receipt.id);
  }
  // Receipts from before origins were kept have none; the same live session and call still close the UI state.
  if (isTracked && (!approved || isMatched)) setApprovedOntologyWriteTracked(null);
}
