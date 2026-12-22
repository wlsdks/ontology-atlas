import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const detect = vi.fn();
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({ detectAcpRuntimes: () => detect() }));

const { useNoAgentHere } = await import('./use-no-agent-here');

describe('useNoAgentHere', () => {
  beforeEach(() => {
    detect.mockReset();
  });

  it('asks nothing while Claude Code is there', () => {
    expect(renderHook(() => useNoAgentHere(false)).result.current).toBe(false);
    expect(detect).not.toHaveBeenCalled();
  });

  it('says none only when no agent program was found', async () => {
    detect.mockResolvedValue([{ id: 'claude-acp', cliPath: null }, { id: 'codex-acp', cliPath: null }]);
    const { result } = renderHook(() => useNoAgentHere(true));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe(true));
  });

  it.each([
    ['another agent is here', () => Promise.resolve([{ id: 'codex-acp', cliPath: '/usr/local/bin/codex' }])],
    ['detection failed', () => Promise.reject(new Error('refused'))],
  ])('does not claim an empty computer when %s', async (_name, answer) => {
    detect.mockImplementation(answer);
    const { result } = renderHook(() => useNoAgentHere(true));
    await waitFor(() => expect(result.current).toBe(false));
  });
});
