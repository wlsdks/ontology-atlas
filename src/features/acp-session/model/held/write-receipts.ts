import type { AcpWorkDecision, AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpEvent } from '../conversation/acp-events';
import type { PendingPermission } from '../permissions/ask-permission';
import { endedReceipt, workReceipt } from '../work-receipts/work-receipt';

const ENDS: Readonly<Record<string, 'completed' | 'failed' | 'cancelled'>> = {
  completed: 'completed', failed: 'failed', cancelled: 'cancelled', interrupted: 'cancelled',
};

type AskedWrite = Pick<PendingPermission, 'request' | 'origin'>;

export interface WriteReceipts {
  /** The person answered the card of a write by the Atlas server. `isOver`: its conversation is no longer read, so how the write ends will not be told. */
  decided: (card: AskedWrite, decision: AcpWorkDecision, runtimeId: string, isOver: boolean) => void;
  /** A write by the Atlas server went without a card. */
  applied: (write: AskedWrite, runtimeId: string) => void;
  /** Ends the record of each allowed write whose call ended. */
  settle: (events: readonly AcpEvent[]) => void;
  /** Ends the rest: whether they were written was never told. */
  close: () => void;
}

export function createWriteReceipts(emit: (receipt: AcpWorkReceipt) => void): WriteReceipts {
  const open = new Map<string, { call: string | null; receipt: AcpWorkReceipt }>();
  const end = (id: string, receipt: AcpWorkReceipt, how: 'completed' | 'failed' | 'cancelled') => {
    open.delete(id);
    emit(endedReceipt(receipt, how));
  };
  const begin = ({ request, origin }: AskedWrite, decision: AcpWorkDecision, runtimeId: string, appliedWithoutReview: boolean) => {
    const receipt = workReceipt({
      request, origin, decision, runtimeId,
      sessionId: origin?.turn?.sessionId ?? null,
      userRequest: origin?.turn?.text ?? null,
      result: decision === 'allowed' ? 'pending' : 'not-run',
      at: new Date().toISOString(),
      appliedWithoutReview,
    });
    emit(receipt);
    if (decision === 'allowed') open.set(receipt.id, { call: request.toolCallId, receipt });
    return receipt;
  };
  return {
    decided(card, decision, runtimeId, isOver) {
      const receipt = begin(card, decision, runtimeId, false);
      if (decision === 'allowed' && isOver) end(receipt.id, receipt, 'cancelled');
    },
    applied(write, runtimeId) {
      begin(write, 'allowed', runtimeId, true);
    },
    settle(events) {
      for (const [id, { call, receipt }] of open) {
        const row = events.findLast((event) => event.kind === 'tool' && event.id === call);
        const how = row?.kind === 'tool' ? ENDS[row.status] : undefined;
        if (how) end(id, receipt, how);
      }
    },
    close() {
      for (const [id, { receipt }] of open) end(id, receipt, 'cancelled');
    },
  };
}
