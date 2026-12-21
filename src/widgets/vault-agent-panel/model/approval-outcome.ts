import type { AgentToolApproval } from '@/features/vault-agent';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCopy, type FailureLookup } from '@/shared/lib/failures/failure-code';

/**
 * What the approval card says after Apply. A coded rejection is read through the `failures`
 * catalogue with the card's own sentence as the fallback, so no row shows a code or the machine's
 * English. A server's own error reply is written for the agent and stays on its row as it came.
 */

/** The call went out and no answer confirmed it: the write may or may not be on disk. */
const UNCONFIRMED = new Set(['tools-timed-out', 'tools-ended']);

export interface ApprovalRowOutcome {
  unconfirmed: boolean;
  /** The code the app rejected the call with, for `data-error-code`; null for a server reply. */
  code: string | null;
  /** The sentence shown on the row; null when the outcome line says it for several rows at once. */
  reason: string | null;
}

export interface ApprovalOutcome {
  rows: ReadonlyMap<string, ApprovalRowOutcome>;
  notWritten: number;
  unconfirmed: number;
  /** Reasons said once for every row that shares them, in row order. */
  shared: readonly string[];
}

/** A server reply that refused a write ends with the whole file for the agent; the person reads the message. */
function messageOf(failureText: string): string {
  const [message = ''] = failureText.split('\n{"currentRevision":');
  return message;
}

/**
 * A reason held by several rows, or the only reason there is, is said once on the outcome line;
 * a reason only one row of several has stays on that row.
 */
export function approvalOutcome(
  failures: AgentToolApproval['failures'],
  sentences: { lookup: FailureLookup; callFailed: string },
): ApprovalOutcome {
  const failed = (failures ?? []).map((failure) => {
    if (failure.from === 'tool') return { id: failure.id, code: null, unconfirmed: false, sentence: messageOf(failure.text), shareable: false };
    const raw = parseNativeError(failure.text).code;
    return {
      id: failure.id,
      code: raw,
      unconfirmed: raw !== null && UNCONFIRMED.has(raw),
      sentence: failureCopy(failure.text, sentences.callFailed, sentences.lookup).sentence,
      shareable: true,
    };
  });
  const coded = failed.filter((row) => row.shareable);
  const holders = new Map<string, number>();
  for (const row of coded) holders.set(row.sentence, (holders.get(row.sentence) ?? 0) + 1);
  const saidOnce = (sentence: string) => (holders.get(sentence) ?? 0) > 1 || (holders.size === 1 && coded.length === failed.length);
  const shared: string[] = [];
  const rows = new Map<string, ApprovalRowOutcome>();
  for (const row of failed) {
    const once = row.shareable && saidOnce(row.sentence);
    if (once && !shared.includes(row.sentence)) shared.push(row.sentence);
    rows.set(row.id, { unconfirmed: row.unconfirmed, code: row.code, reason: once ? null : row.sentence });
  }
  const unconfirmed = failed.filter((row) => row.unconfirmed).length;
  return { rows, notWritten: failed.length - unconfirmed, unconfirmed, shared };
}
