import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

const detect = vi.fn();
vi.mock('@/shared/lib/agent-chat/agent-runtimes', () => ({ detectAgentRuntimes: () => detect() }));

const { agentsHereOf, useAgentsHere } = await import('./use-agents-here');

const found = (...ids: string[]) => ['claude-acp', 'codex-acp', 'gemini'].map(id => ({ id, cliPath: ids.includes(id) ? `/usr/local/bin/${id}` : null }));

it.each([
  ['nothing', found(), { none: true, command: null, others: false }],
  ['both agents Atlas reads', found('claude-acp', 'codex-acp'), { none: false, command: 'claude', others: false }],
  ['Codex alone', found('codex-acp'), { none: false, command: 'codex', others: false }],
  ['Claude Code and one Atlas does not read', found('claude-acp', 'gemini'), { none: false, command: 'claude', others: true }],
  ['only one Atlas does not read', found('gemini'), { none: false, command: null, others: true }],
])('says what to start with %s here', (_name, runtimes, expected) => {
  expect(agentsHereOf(runtimes)).toEqual(expected);
});

it('claims no empty computer when the search failed', async () => {
  detect.mockRejectedValue(new Error('refused'));
  const { result } = renderHook(() => useAgentsHere(true));
  expect(result.current).toBeNull();
  await waitFor(() => expect(result.current).toEqual({ none: false, command: null, others: false }));
});
