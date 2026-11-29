import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { AgentToolApproval } from '@/features/vault-agent';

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
  cancelled: 'cancelled',
  failed: (count) => `${count} failed`,
};

const PREVIEW = 'Would bind /elsewhere as the code folder of projects/app.\n  Nothing written yet.';

function approval(overrides: Partial<AgentToolApproval> = {}): AgentToolApproval {
  return {
    id: 'a',
    status: 'pending',
    reason: 'policy',
    calls: [
      { id: 'c1', name: 'connect_project_source', args: { confirm: true }, shown: PREVIEW, shownKind: 'preview' },
      { id: 'c2', name: 'patch_concept', args: { slug: 'x' }, shown: '{\n  "slug": "x"\n}', shownKind: 'arguments' },
    ],
    ...overrides,
  };
}

describe('AgentToolApprovalCard', () => {
  it('shows each call\'s text exactly as the server or the model gave it, and why it waits', () => {
    render(<AgentToolApprovalCard approval={approval()} labels={LABELS} onApply={vi.fn()} onCancel={vi.fn()} />);
    const shown = screen.getAllByTestId('agent-tool-approval-shown');
    // textContent keeps line breaks and indentation: what is shown is what is decided on.
    expect(shown.map((node) => node.textContent)).toEqual([PREVIEW, '{\n  "slug": "x"\n}']);
    expect(screen.getAllByTestId('agent-tool-approval-call').map((row) => row.textContent)).toEqual([
      expect.stringContaining('preview'),
      expect.stringContaining('arguments'),
    ]);
    expect(screen.getByTestId('agent-tool-approval-reason')).toHaveTextContent('policy');
  });

  it('applies or cancels on the person\'s press only, and shows the outcome once settled', () => {
    const onApply = vi.fn();
    const onCancel = vi.fn();
    const view = render(<AgentToolApprovalCard approval={approval()} labels={LABELS} onApply={onApply} onCancel={onCancel} />);
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('agent-tool-approval-apply'));
    expect(onApply).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('agent-tool-approval-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);

    view.rerender(
      <AgentToolApprovalCard
        approval={approval({ status: 'failed', failures: [{ id: 'c2', text: 'concept-not-found' }] })}
        labels={LABELS}
        onApply={onApply}
        onCancel={onCancel}
      />,
    );
    expect(screen.queryByTestId('agent-tool-approval-apply')).toBeNull();
    expect(screen.getByTestId('agent-tool-approval-outcome')).toHaveTextContent('1 failed');
    expect(screen.getByRole('alert')).toHaveTextContent('concept-not-found');
  });
});
