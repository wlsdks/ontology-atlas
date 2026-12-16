import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AgentConnectionIdentity, type AgentConnectionKind } from './agent-connection-identity';

function renderBlock(kind: AgentConnectionKind, extra: Partial<Parameters<typeof AgentConnectionIdentity>[0]> = {}) {
  return render(<AgentConnectionIdentity kind={kind} label="Connection" name="Name" note="Where it goes" {...extra} />);
}

describe('AgentConnectionIdentity', () => {
  it.each([
    ['program', 'rounded-full'],
    ['key', 'rounded-chip'],
    ['local', 'rounded-chip'],
    ['none', 'border-dashed'],
  ] as const)('tells a %s connection by its tile shape', (kind, shape) => {
    renderBlock(kind);
    expect(screen.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', kind);
    expect(screen.getByTestId('agent-connection-identity').querySelector(`[data-connection-tile="${kind}"]`)).toHaveClass(shape);
  });

  it('shows a model only when one is known', () => {
    const { rerender } = renderBlock('local', { model: 'qwen3:8b' });
    expect(screen.getByTestId('agent-connection-model')).toHaveTextContent('qwen3:8b');
    rerender(<AgentConnectionIdentity kind="key" label="Connection" name="Anthropic" note="n" />);
    expect(screen.queryByTestId('agent-connection-model')).not.toBeInTheDocument();
  });

  it('opens the log on a press and draws no log link without one', () => {
    const onOpen = vi.fn();
    const { rerender } = renderBlock('key', { badge: 'API key', log: { label: 'Log', onOpen } });
    fireEvent.click(screen.getByTestId('agent-connection-log'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('agent-connection-badge')).toHaveTextContent('API key');
    rerender(<AgentConnectionIdentity kind="program" label="Connection" name="Claude Code" badge="Coding agent" note="n" />);
    expect(screen.queryByTestId('agent-connection-log')).not.toBeInTheDocument();
  });
});
