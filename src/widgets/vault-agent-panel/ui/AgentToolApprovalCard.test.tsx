import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AgentToolApproval } from '@/features/vault-agent';

import failures from '../../../../messages/en/failures.json';
import vaultAgentPanel from '../../../../messages/en/vaultAgentPanel.json';
import { approvalOutcome } from '../model/approval-outcome';
import { AgentToolApprovalCard, type AgentToolApprovalLabels } from './AgentToolApprovalCard';

const LABELS: AgentToolApprovalLabels = {
  title: (count) => `${count} wait`,
  reason: { 'ask-every-write': 'ask', 'undo-not-ready': 'no undo', policy: 'policy' },
  shownPreview: 'preview',
  shownArguments: 'arguments',
  apply: (count) => `apply ${count}`,
  applying: 'applying',
  cancel: 'cancel',
  applied: 'applied',
  cancelled: { person: 'cancelled', answerer: 'another agent chosen', permission: 'connection gone', stopped: 'stopped elsewhere' },
  failed: (count) => `${count} failed`,
  unconfirmed: (count) => `${count} unconfirmed`,
  rowNotWritten: 'not written',
  rowUnconfirmed: 'maybe written',
};

const catalogue: Record<string, string> = failures;
const CALL_FAILED = vaultAgentPanel.approval.callFailed;
const outcomeOf = (state: AgentToolApproval) => approvalOutcome(state.failures, { lookup: (code) => catalogue[code], callFailed: CALL_FAILED, sourceAccessRequired: '' });

function Card({ state }: { state: AgentToolApproval }) {
  return <AgentToolApprovalCard approval={state} outcome={outcomeOf(state)} labels={LABELS} onApply={vi.fn()} onCancel={vi.fn()} />;
}

const PREVIEW = 'Would bind /elsewhere as the code folder of projects/app.\n  Nothing written yet.';

function approval(overrides: Partial<AgentToolApproval> = {}): AgentToolApproval {
  return {
    id: 'a',
    status: 'pending',
    reason: 'policy',
    calls: [
      { id: 'c1', name: 'connect_project_source', args: { confirm: true }, shown: PREVIEW, shownKind: 'preview', files: null },
      { id: 'c2', name: 'patch_concept', args: { slug: 'x' }, shown: '{\n  "slug": "x"\n}', shownKind: 'arguments', files: ['x.md'] },
    ],
    ...overrides,
  };
}

describe('AgentToolApprovalCard', () => {
  it.each([
    [undefined, 'cancelled'], ['answerer', 'another agent chosen'], ['permission', 'connection gone'], ['stopped', 'stopped elsewhere'],
  ] as const)('says why a card is gone (%s)', (wentBecause, said) => {
    render(<Card state={approval({ status: 'cancelled', wentBecause })} />);
    expect(screen.getByTestId('agent-tool-approval-settled')).toHaveTextContent(said);
  });

  it('shows each call\'s text exactly as the server or the model gave it, and why it waits', () => {
    render(<Card state={approval()} />);
    const shown = screen.getAllByTestId('agent-tool-approval-shown');
    // textContent keeps line breaks and indentation: what is shown is what is decided on.
    expect(shown.map((node) => node.textContent)).toEqual([PREVIEW, '{\n  "slug": "x"\n}']);
    expect(screen.getAllByTestId('agent-tool-approval-call').map((row) => row.textContent)).toEqual([
      expect.stringContaining('preview'),
      expect.stringContaining('arguments'),
    ]);
    expect(screen.getByTestId('agent-tool-approval-reason')).toHaveTextContent('policy');
  });

  it('does not answer the second press of the double click that answered the card before it', () => {
    const onApply = vi.fn();
    const next = approval();
    render(<AgentToolApprovalCard approval={next} outcome={outcomeOf(next)} labels={LABELS} onApply={onApply} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByTestId('agent-tool-approval-apply'), { detail: 2 });
    expect(onApply).not.toHaveBeenCalled();
  });

  it('applies or cancels on the person\'s press only, and once settled shows the outcome instead of the wait', () => {
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const pending = approval();
    const view = render(<AgentToolApprovalCard approval={pending} outcome={outcomeOf(pending)} labels={LABELS} onApply={onApply} onCancel={onCancel} />);
    expect(screen.getByText('2 wait')).toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agent-tool-approval-apply'));
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('agent-tool-approval-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    view.rerender(<Card state={approval({ status: 'failed', failures: [{ id: 'c2', text: 'concept-not-found', from: 'tool' }] })} />);
    expect(screen.queryByTestId('agent-tool-approval-apply')).toBeNull();
    expect(screen.getByTestId('agent-tool-approval-outcome')).toHaveTextContent('1 failed');
    // A settled card no longer says its writes wait.
    expect(screen.queryByText('2 wait')).toBeNull();
    expect(screen.queryByTestId('agent-tool-approval-reason')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('1 failed');
    expect(screen.getByTestId('agent-tool-approval-row-reason')).toHaveTextContent('concept-not-found');
  });

  it.each(['applied', 'cancelled'] as const)('once %s, says so first and leaves every row without a label', (status) => {
    render(<Card state={approval({ status })} />);
    const card = screen.getByTestId('agent-tool-approval');
    expect(card.firstElementChild).toBe(screen.getByTestId('agent-tool-approval-settled'));
    expect(screen.getByTestId('agent-tool-approval-outcome')).toHaveTextContent(status);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(card).not.toHaveTextContent(/preview|arguments/);
    expect(screen.queryAllByTestId('agent-tool-approval-row-state')).toEqual([]);
  });

  it('says which writes were not written and which are unconfirmed, with no code or detail on any line', () => {
    const calls = ['h1', 'h2', 'h3', 'h4'].map((id) => ({ id, name: 'patch_concept', args: {}, shown: '{}', shownKind: 'arguments' as const, files: null }));
    const rejected = ['held-write-unknown', 'tools-refused: {"code":-32602,"message":"refused"}', 'tools-timed-out: tools/call', 'tools-ended: the server ended'];
    render(<Card state={approval({ status: 'failed', calls, failures: calls.map(({ id }, at) => ({ id, text: rejected[at]!, from: 'app' as const })) })} />);

    const card = screen.getByTestId('agent-tool-approval');
    for (const line of card.querySelectorAll('p')) {
      expect(line.textContent).not.toMatch(/held-write-unknown|tools-|refused"|-32602|tools\/call|the server ended/);
    }
    // The two the server never ran share one sentence, said once.
    expect(screen.getAllByText(CALL_FAILED)).toHaveLength(1);
    expect(screen.getByTestId('agent-tool-approval-shared-reason')).toHaveTextContent(CALL_FAILED);
    const rows = screen.getAllByTestId('agent-tool-approval-call');
    expect(within(rows[2]!).getByTestId('agent-tool-approval-row-reason')).toHaveTextContent(catalogue['tools-timed-out']!);
    expect(within(rows[3]!).getByTestId('agent-tool-approval-row-reason')).toHaveTextContent(catalogue['tools-ended']!);
    // Each row's reason describes that row; the one alert is the answer, which comes before the rows.
    for (const row of rows.slice(2)) {
      expect(row.getAttribute('aria-describedby')).toBe(within(row).getByTestId('agent-tool-approval-row-reason').id);
    }
    expect(rows.slice(0, 2).map((row) => row.getAttribute('aria-describedby'))).toEqual([null, null]);
    expect(screen.getAllByRole('alert')).toEqual([screen.getByTestId('agent-tool-approval-settled')]);
    expect(card.firstElementChild).toBe(screen.getByTestId('agent-tool-approval-settled'));
    expect(card).not.toHaveTextContent('arguments');
    expect(screen.getAllByTestId('agent-tool-approval-row-state').map((word) => word.textContent)).toEqual(['not written', 'not written', 'maybe written', 'maybe written']);
    expect(rows.map((row) => [row.dataset.callFailed, row.dataset.callUnconfirmed, row.dataset.errorCode])).toEqual([
      ['true', undefined, 'held-write-unknown'],
      ['true', undefined, 'tools-refused'],
      [undefined, 'true', 'tools-timed-out'],
      [undefined, 'true', 'tools-ended'],
    ]);
    // A write that may be on disk is never counted as not written.
    expect([...screen.getByTestId('agent-tool-approval-outcome').children].map((count) => count.textContent)).toEqual(['2 failed', '2 unconfirmed']);
    expect(screen.getByTestId('agent-tool-approval-shared-reason').textContent).not.toContain(catalogue['tools-ended']!);
  });
});
