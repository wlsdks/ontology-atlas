import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { agentTextOfLastTurn, useTurnEnd } from './use-turn-end';

const events: TalkEvent[] = [
  { kind: 'user', id: 'u1', text: 'Fix it.' },
  { kind: 'agent', id: 'a1', text: 'Old.' },
  { kind: 'user', id: 'u2', text: 'Check it.' },
  { kind: 'agent', id: 'a2', text: 'Ran both.' },
  { kind: 'thought', id: 't1', text: 'Hmm.' },
  { kind: 'agent', id: 'a3', text: 'ATLAS-CHECK-RESULT {}' },
];

type Props = Parameters<typeof useTurnEnd>[0];

describe('useTurnEnd', () => {
  it('reads the agent’s words since the last person turn', () => {
    expect(agentTextOfLastTurn(events)).toBe('Ran both.\nATLAS-CHECK-RESULT {}');
  });

  it('tells each turn’s end once: answered, stopped, or failed', () => {
    const onTurnEnded = vi.fn();
    const { rerender } = renderHook((props: Props) => useTurnEnd(props), {
      initialProps: { status: 'ready', events, stopping: false, onTurnEnded },
    });
    rerender({ status: 'thinking', events, stopping: false, onTurnEnded });
    rerender({ status: 'ready', events, stopping: false, onTurnEnded });
    expect(onTurnEnded).toHaveBeenLastCalledWith({ ended: 'answered', agentText: 'Ran both.\nATLAS-CHECK-RESULT {}' });

    rerender({ status: 'thinking', events, stopping: false, onTurnEnded });
    rerender({ status: 'thinking', events, stopping: true, onTurnEnded });
    rerender({ status: 'ready', events, stopping: false, onTurnEnded });
    expect(onTurnEnded).toHaveBeenLastCalledWith(expect.objectContaining({ ended: 'stopped' }));

    rerender({ status: 'error', events, stopping: false, onTurnEnded });
    rerender({ status: 'exited', events, stopping: false, onTurnEnded });
    expect(onTurnEnded).toHaveBeenLastCalledWith(expect.objectContaining({ ended: 'failed' }));
    expect(onTurnEnded).toHaveBeenCalledTimes(3);
  });
});
