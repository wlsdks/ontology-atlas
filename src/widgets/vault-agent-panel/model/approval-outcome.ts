import type { AgentToolApproval } from '@/features/vault-agent';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCopy, type FailureLookup } from '@/shared/lib/failures/failure-code';

/**
 * What the approval card says after Apply. A coded rejection is read through the `failures`
 * catalogue with the card's own sentence as the fallback, so no row shows a code or the machine's
 * English. A server's own error reply is written for the agent and stays on its row as it came.
 */

/**
 * The codes that prove a held write is not on disk: the app refused it, or could not start or
 * reach the server, before the line went out (`vault_agent_tools.rs`); the server refused the call
 * before running it (`tools-refused`, a JSON-RPC error); or it answered that it changed no file
 * (`tools-wrote-nothing`). Any other rejection, a new code or an uncoded one included, leaves the
 * write unconfirmed: calling a write that may be on disk "not written" is the one false sentence
 * this card must not say. `approval-not-written.contract` holds the list to `unanswered()`'s arms.
 */
export const NOT_WRITTEN_CODES: ReadonlySet<string> = new Set([
  'held-write-unknown',
  'source-root-not-granted',
  'tool-not-allowed',
  'tool-arguments-invalid',
  'tools-unavailable',
  'tools-refused',
  'tools-wrote-nothing',
  'vault-root-not-granted',
  'vault-path-unresolvable',
]);

/** The sentence an unconfirmed write shows when its code has none of its own. */
const UNCONFIRMED_SENTENCE = 'tools-ended';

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
  sentences: { lookup: FailureLookup; callFailed: string; sourceAccessRequired: string },
): ApprovalOutcome {
  // Asked again the write is refused again, so the card's own sentence would be false.
  const lookup: FailureLookup = (code) => (code === 'source-root-not-granted' ? sentences.sourceAccessRequired : sentences.lookup(code));
  const failed = (failures ?? []).map((failure) => {
    // The server's own error reply: its writes apply all or nothing, so a refused call wrote none.
    if (failure.from === 'tool') return { id: failure.id, code: null, unconfirmed: false, sentence: messageOf(failure.text), shareable: false };
    const raw = parseNativeError(failure.text).code;
    const unconfirmed = raw === null || !NOT_WRITTEN_CODES.has(raw);
    // An unconfirmed write never borrows a sentence that says nothing was written.
    const known = raw !== null && lookup(raw) !== undefined;
    return {
      id: failure.id,
      code: raw,
      unconfirmed,
      sentence:
        unconfirmed && !known
          ? (lookup(UNCONFIRMED_SENTENCE) ?? sentences.callFailed)
          : failureCopy(failure.text, sentences.callFailed, lookup).sentence,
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
