/**
 * A resumed conversation on the screen. The agent tells its history again before it answers
 * `session/load` (`tests/fixtures/acp-session-load.ts` says what each one sends); it comes back as
 * ordinary turns, and nothing in it is live.
 */
import { act, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CLAUDE_AFTER_THE_ANSWER, CLAUDE_HISTORY, CODEX_HISTORY } from '@/tests/fixtures/acp-session-load';
import { bridge, emit, replyTo, resetPanelHarness, startUserTurn, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

const CONVERSATION = { sessionId: 's-past', cwd: '/vault', title: 'What takes money?', updatedAt: '2026-12-18T09:00:00.000Z' };
const words = (sessionUpdate: string, text: string, messageId: string) => ({ sessionUpdate, content: { type: 'text', text }, messageId });

const tell = (updates: readonly Record<string, unknown>[], sessionId = 's-past') => act(async () => {
  for (const update of updates) emit({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
});
const answerLoad = () => act(async () => { replyTo('session/load', {}); });
const status = () => screen.getByTestId('acp-chat-panel').getAttribute('data-acp-status');
/** The transcript as a person reads it: whose line it is and its words, or a call and how it ended. */
const transcript = () => [...document.querySelectorAll<HTMLElement>('[data-acp-entry]:not([data-acp-entry="tool-run"])')].map((entry) =>
  entry.dataset.acpEntry === 'tool' ? `tool ${entry.dataset.toolOutcome}` : `${entry.dataset.acpEntry}: ${entry.textContent}`);

/** The panel with the agent asked to load the folder's latest conversation, and waiting for it. */
async function loading(props: Partial<ComponentProps<typeof AcpChatPanel>> = {}) {
  render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest {...props} />);
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/list')).toBe(true));
  replyTo('session/list', { sessions: [CONVERSATION] });
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/load')).toBe(true));
}

const CLAUDE_TRANSCRIPT = [
  'user: What takes money?',
  // The finished turn's one thought stands behind its button, as in a live conversation.
  'tool done',
  'agent: A charge does.',
  'user: Write it down.',
  'tool done',
  'agent: Written.',
  // It never ended, and it does not run now.
  'tool unfinished',
];

describe('a resumed conversation', () => {
  it('comes back with its prompts, answers and calls as Claude tells them, and takes its commands after the answer', async () => {
    await loading();
    await tell(CLAUDE_HISTORY);
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    expect(transcript()).toEqual(CLAUDE_TRANSCRIPT);
    await tell([CLAUDE_AFTER_THE_ANSWER]);
    expect(transcript()).toEqual(CLAUDE_TRANSCRIPT);
  });

  it('comes back as Codex tells it', async () => {
    await loading({ runtimeId: 'codex-acp', runtimeLabel: 'Codex' });
    await tell(CODEX_HISTORY);
    await answerLoad();
    await act(async () => { replyTo('session/set_mode', {}); });
    await waitFor(() => expect(status()).toBe('ready'));
    expect(transcript()).toEqual([
      'user: What takes money?', 'tool done', 'agent: I read the map.\nA charge does.',
      'user: Run the tests.', 'tool done', 'agent: They pass.',
    ]);
  });

  it('comes back from an agent that tells it after the answer', async () => {
    await loading();
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    await tell(CLAUDE_HISTORY);
    expect(transcript()).toEqual(CLAUDE_TRANSCRIPT);
    expect(status()).toBe('ready');
  });

  it('moves no map, records no work and shows no working state, and the next turn is live again', async () => {
    const heard = { onMapIntent: vi.fn(), onWorkReceipt: vi.fn(), onTerminalToolObservation: vi.fn(), onTurnToolActivityChange: vi.fn(), onTurnStarted: vi.fn(() => null) };
    await loading({ ...heard, knownSlugs: new Set(['capabilities/charge']) });
    // Only the first turn, so its read of one concept is the last thing the conversation did.
    await tell(CLAUDE_HISTORY.slice(0, 5));
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    expect(heard.onMapIntent).not.toHaveBeenCalled();
    expect(heard.onWorkReceipt).not.toHaveBeenCalled();
    expect(heard.onTerminalToolObservation).not.toHaveBeenCalled();
    expect(heard.onTurnToolActivityChange.mock.calls.filter(([activity]) => activity !== null)).toEqual([]);
    expect(heard.onTurnStarted).not.toHaveBeenCalled();
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();

    await startUserTurn('And what pays it back?');
    await tell([{ ...CLAUDE_HISTORY[2], toolCallId: 'toolu_9' }, { ...CLAUDE_HISTORY[3], toolCallId: 'toolu_9' }]);
    expect(heard.onMapIntent).toHaveBeenCalledWith({ kind: 'focus', slug: 'capabilities/charge', toolCallId: 'toolu_9' });
    expect(heard.onTerminalToolObservation).toHaveBeenCalledTimes(1);
    expect(transcript().slice(0, 3)).toEqual(CLAUDE_TRANSCRIPT.slice(0, 3));
  });

  it('takes no line of another conversation', async () => {
    await loading();
    await tell(CLAUDE_HISTORY, 's-another');
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    expect(transcript()).toEqual([]);
  });

  it('keeps what came of a history cut short, and says so in one line', async () => {
    await loading();
    await tell(CLAUDE_HISTORY.slice(0, 5));
    const load = bridge.sent.findLast((message) => message.method === 'session/load');
    await act(async () => { emit({ jsonrpc: '2.0', id: load?.id, error: { code: -32603, message: 'Session s-past is closing' } }); });
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-new' });
    await waitFor(() => expect(status()).toBe('ready'));
    expect(transcript()).toEqual([...CLAUDE_TRANSCRIPT.slice(0, 3), 'notice: notice.replayCutShort']);
  });

  it('draws a history of hundreds of turns once, when it is whole', async () => {
    await loading();
    const turns = 300;
    let drawn = 0;
    const watched = new MutationObserver(() => { drawn += 1; });
    watched.observe(screen.getByTestId('acp-chat-panel'), { childList: true, subtree: true });
    await tell(Array.from({ length: turns }, (_, turn) => [
      words('user_message_chunk', `Question ${turn}`, `u-${turn}`),
      { ...CLAUDE_HISTORY[2], toolCallId: `call-${turn}` },
      { ...CLAUDE_HISTORY[3], toolCallId: `call-${turn}` },
      words('agent_message_chunk', `Answer ${turn}`, `a-${turn}`),
    ]).flat());
    watched.takeRecords();
    expect(drawn, 'times the panel changed while the history arrived').toBe(0);
    watched.disconnect();
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    const rows = transcript();
    expect(rows).toHaveLength(turns * 3);
    expect(rows.slice(-3)).toEqual([`user: Question ${turns - 1}`, 'tool done', `agent: Answer ${turns - 1}`]);
  });
});
