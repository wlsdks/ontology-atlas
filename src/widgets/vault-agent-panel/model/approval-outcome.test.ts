import { describe, expect, it } from 'vitest';

import type { AgentToolApproval } from '@/features/vault-agent';

import failures from '../../../../messages/en/failures.json';
import vaultAgentPanel from '../../../../messages/en/vaultAgentPanel.json';
import { approvalOutcome } from './approval-outcome';

const catalogue: Record<string, string> = failures;
const sentences = { lookup: (code: string) => catalogue[code], callFailed: 'Not written.', sourceAccessRequired: vaultAgentPanel.approval.codeFolderNotAllowed };
type Failure = NonNullable<AgentToolApproval['failures']>[number];
const app = (id: string, text: string): Failure => ({ id, text, from: 'app' });

describe('approvalOutcome', () => {
  it('says the reason of a single failed write once, on the outcome line', () => {
    const outcome = approvalOutcome([app('a', 'tools-unavailable: no pipes')], sentences);
    expect(outcome.shared).toEqual([catalogue['tools-unavailable']]);
    expect(outcome.rows.get('a')).toEqual({ unconfirmed: false, code: 'tools-unavailable', reason: null });
    expect([outcome.notWritten, outcome.unconfirmed]).toEqual([1, 0]);
  });

  it('says a reason several writes share once, whatever their codes and details', () => {
    const outcome = approvalOutcome([app('a', 'held-write-unknown'), app('b', 'tools-refused: {}'), app('c', 'tool-arguments-invalid: x')], sentences);
    expect(outcome.shared).toEqual(['Not written.']);
    expect([...outcome.rows.values()].map((row) => row.reason)).toEqual([null, null, null]);
  });

  it('calls a write unconfirmed unless its code proves it never reached the tool', () => {
    const outcome = approvalOutcome(
      [app('a', 'made-up-after-send: x'), app('b', 'task 3 panicked with message "boom"'), app('c', 'tools-timed-out: tools/call')],
      sentences,
    );
    expect([outcome.notWritten, outcome.unconfirmed]).toEqual([0, 3]);
    expect([...outcome.rows.values()].map((row) => [row.unconfirmed, row.code])).toEqual([
      [true, 'made-up-after-send'],
      [true, null],
      [true, 'tools-timed-out'],
    ]);
    // Neither borrows the card's "no longer waiting, ask again", which a written change makes false.
    expect(outcome.shared).toEqual([catalogue['tools-ended']]);
    expect(outcome.rows.get('c')?.reason).toBe(catalogue['tools-timed-out']);
  });

  it('says of a write refused for a folder the person never opened that it was not written, and why', () => {
    const outcome = approvalOutcome([app('a', 'source-root-not-granted: finalize_project_meaning')], sentences);
    expect([outcome.notWritten, outcome.unconfirmed]).toEqual([1, 0]);
    expect(outcome.shared).toEqual([vaultAgentPanel.approval.codeFolderNotAllowed]);
  });

  it('keeps a reason only one write has on its row, and counts the unconfirmed apart', () => {
    const outcome = approvalOutcome([app('a', 'tools-unavailable'), app('b', 'tools-ended: the server ended')], sentences);
    expect(outcome.shared).toEqual([]);
    expect(outcome.rows.get('a')?.reason).toBe(catalogue['tools-unavailable']);
    expect(outcome.rows.get('b')).toEqual({ unconfirmed: true, code: 'tools-ended', reason: catalogue['tools-ended'] });
    expect([outcome.notWritten, outcome.unconfirmed]).toEqual([1, 1]);
  });

  it('leaves a server reply on its row as the server wrote it, without the file it carries', () => {
    const outcome = approvalOutcome(
      [{ id: 'a', text: 'Error: read it first.\n{"currentRevision":"0123"}', from: 'tool' }, app('b', 'held-write-unknown')],
      sentences,
    );
    expect(outcome.rows.get('a')).toEqual({ unconfirmed: false, code: null, reason: 'Error: read it first.' });
    expect(outcome.rows.get('b')?.reason).toBe('Not written.');
    expect(outcome.shared).toEqual([]);
  });
});
