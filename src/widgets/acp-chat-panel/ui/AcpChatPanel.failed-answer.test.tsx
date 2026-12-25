import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bootSession, bridge, emit, replyTo, resetPanelHarness, startUserTurn, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { announceAcpRuntimesChanged, announceAgentReady } from '@/shared/lib/agent-chat/runtimes-changed';
import { noteSignIn, useIsSignInRefused } from '@/shared/lib/agent-chat/refused-sign-ins';
import { createChatDraftStore } from '@/shared/lib/agent-chat/chat-drafts';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

/** What a person has in front of them after an answer failed: the question, the thread and the way on. */

const native = vi.hoisted(() => ({
  invoke: null as null | ((command: string, args: Record<string, unknown>) => Promise<unknown>),
}));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>(),
  nativeInvoke: () => native.invoke,
}));

const AUTH = 'Internal error: Failed to authenticate: OAuth session expired';
const calls: string[] = [];

function answerNative(signIn: () => Promise<string>) {
  native.invoke = async (command) => {
    calls.push(command);
    if (command === 'acp_setup_plan') return { facts: { signIn: await signIn() } };
    return null;
  };
}

afterEach(async () => {
  await resetPanelHarness();
  keptPanels.reset();
  native.invoke = null;
  calls.length = 0;
});

const panel = () => screen.getByTestId('acp-chat-panel');
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const count = (method: string) => bridge.sent.filter((m) => m.method === method).length;
const refuse = (method: string, message: string) => {
  const call = bridge.sent.findLast((m) => m.method === method);
  emit({ jsonrpc: '2.0', id: call?.id, error: { code: -32603, message } });
};
const say = (text: string) => emit({
  jsonrpc: '2.0',
  method: 'session/update',
  params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } } },
});

async function failWith(message: string) {
  await waitFor(() => expect(bridge.sent.findLast((m) => m.method === 'session/prompt')).toBeTruthy());
  act(() => refuse('session/prompt', message));
  await screen.findByTestId('acp-chat-error');
}

/** Answers the start a retry makes, up to the session's opening. */
async function answerStart(initializes: number) {
  await waitFor(() => expect(count('initialize')).toBe(initializes));
  await act(async () => replyTo('initialize', { protocolVersion: 1 }));
  await waitFor(() => expect(count('session/load')).toBe(initializes - 1));
}
async function reopenAt(initializes: number) {
  await answerStart(initializes);
  await act(async () => replyTo('session/load', { sessionId: 's-1' }));
  await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
}

async function reopenAtPrompt(initializes: number) {
  await answerStart(initializes);
  await act(async () => replyTo('session/load', { sessionId: 's-1' }));
  await waitFor(() => expect(count('session/prompt')).toBe(initializes));
}

const errorButtons = () => [...screen.getByTestId('acp-chat-error').querySelectorAll<HTMLElement>('a, button')]
  .map((button) => button.dataset.testid)
  .filter((id) => id === 'acp-chat-error-retry' || id === 'connect-in-agents');

describe('an answer that failed', () => {
  it('leaves the question in the box and the thread on screen, through two failures and a retry each', async () => {
    await bootSession();
    await startUserTurn('What is a refund?');
    await act(async () => { say('Money returned to the buyer.'); replyTo('session/prompt', { stopReason: 'end_turn' }); });
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));

    for (const round of [2, 3]) {
      if (box().value === '') fireEvent.change(box(), { target: { value: 'And a chargeback?' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(count('session/prompt')).toBe(round));
      expect(box().value).toBe('');
      await failWith('fetch failed');
      expect(box().value).toBe('And a chargeback?');
      expect(screen.getByTestId('acp-chat-new')).toBeEnabled();
      expect(screen.getByTestId('acp-chat-error').textContent?.includes('trouble.again')).toBe(round === 3);

      fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
      await reopenAt(round);
      expect(count('session/new')).toBe(1);
      expect(count('session/prompt')).toBe(round);
      expect(box().value).toBe('And a chargeback?');
      expect(screen.getByTestId('acp-chat-transcript').textContent).toContain('Money returned to the buyer.');
    }
  });

  it('does not take back a question the agent had begun, nor write over what the box holds', async () => {
    await bootSession();
    await startUserTurn('What is a refund?');
    await act(async () => say('Money returned to'));
    await failWith('fetch failed');
    expect(box().value).toBe('');
    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await reopenAt(2);
    await startUserTurn('And a chargeback?');
    fireEvent.change(box(), { target: { value: 'Later: list the fees.' } });
    await waitFor(() => expect(count('session/prompt')).toBe(2));
    await failWith('fetch failed');
    expect(box().value).toBe('Later: list the fees.');
  });

  it('keeps the returned question for the dock that opens next', async () => {
    const draftStore = createChatDraftStore(null);
    await bootSession({ draftStore });
    await startUserTurn('What is a refund?');
    await failWith('fetch failed');
    cleanup();
    bridge.sent = [];
    await bootSession({ draftStore });
    expect(box().value).toBe('What is a refund?');
    expect(count('session/prompt')).toBe(0);
  });

  it('returns a folded app block folded', async () => {
    const text = 'Check this concept.\n\nScope:\n- capabilities/refund';
    const { rerenderPanel } = await bootSession();
    rerenderPanel({ openingRequest: { text, nonce: 5 } });
    await failWith('fetch failed');
    expect(box().value).toBe('Check this concept.');
    fireEvent.click(screen.getByTestId('acp-chat-seated-detail'));
    expect(screen.getByTestId('acp-chat-seated-detail-text').textContent).toContain('capabilities/refund');
  });

  it.each([
    ['a line of its own', { openingRequest: { text: 'Map the rest.', shown: 'Mapping, part 1', nonce: 6 } }],
    ['a fix', { fixId: 'atlas/fix-1', openingRequest: { text: 'Fix this workaround.', nonce: 7 } }],
    ['an investigation', {
      openingRequest: {
        text: 'Investigate this gap.', nonce: 8,
        investigation: { runtimeId: 'claude-acp', revalidate: async () => true },
      },
    }],
  ])('never puts a request the app wrote in the box: %s', async (_name, props) => {
    const { rerenderPanel } = await bootSession({}, {
      currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }],
    });
    rerenderPanel(props);
    await failWith('fetch failed');
    expect(box().value).toBe('');
  });

  it('says in the conversation that it could not be reopened, and keeps the rows and the question', async () => {
    await bootSession();
    await startUserTurn('What is a refund?');
    await failWith('fetch failed');
    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await answerStart(2);
    await act(async () => refuse('session/load', 'no such session'));
    await waitFor(() => expect(count('session/new')).toBe(2));
    await act(async () => replyTo('session/new', { sessionId: 's-2' }));
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    expect(screen.getByTestId('acp-chat-transcript').textContent).toContain('What is a refund?');
    expect(screen.getByText('trouble.notReopened')).toBeTruthy();
    expect(box().value).toBe('What is a refund?');
  });

  it('draws one card when the agent dies, saying what it had done is kept only when it had begun', async () => {
    await bootSession();
    await startUserTurn('What is a refund?');
    await waitFor(() => expect(count('session/prompt')).toBe(1));
    act(() => bridge.exit?.(1));
    expect(screen.getByTestId('acp-chat-error')).toHaveAttribute('data-trouble', 'exited');
    expect(screen.getByTestId('acp-chat-error').textContent).not.toContain('trouble.exited.kept');
    expect(document.querySelector('[data-acp-entry="notice"]')).toBeNull();
    expect(box().value).toBe('What is a refund?');

    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await reopenAt(2);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(count('session/prompt')).toBe(2));
    await act(async () => say('Money returned to'));
    act(() => bridge.exit?.(1));
    expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.exited.kept trouble.again');
    expect(box().value).toBe('');
  });
});

describe('an agent that exits while idle', () => {
  async function answeredThenExited(props: Parameters<typeof bootSession>[0] = {}) {
    if (props.keepKey) render(<AcpChatPanelKeeper />);
    const view = await bootSession(props);
    await startUserTurn('What is a refund?');
    await act(async () => { say('Money returned to the buyer.'); replyTo('session/prompt', { stopReason: 'end_turn' }); });
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    await act(async () => bridge.exit?.(1));
    return view;
  }

  it.each([['ends with its screen', {}], ['is kept', { keepKey: 'exit:/vault' }]])(
    'asks nothing of the person, and their next message starts the same session and goes out: a panel that %s', async (_name, props) => {
      await answeredThenExited(props);
      expect(panel()).toHaveAttribute('data-acp-status', 'ready');
      expect(screen.queryByTestId('acp-chat-error')).toBeNull();
      expect(document.querySelector('[data-acp-entry="notice"]')).toBeNull();
      expect(box()).toBeEnabled();
      expect(count('initialize')).toBe(1);

      fireEvent.change(box(), { target: { value: 'And a chargeback?' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      expect((await screen.findByTestId('acp-starting-held')).textContent).toContain('And a chargeback?');
      await answerStart(2);
      await act(async () => replyTo('session/load', { sessionId: 's-1' }));
      await waitFor(() => expect(count('session/prompt')).toBe(2));
      expect(JSON.stringify(bridge.sent.findLast((m) => m.method === 'session/prompt'))).toContain('And a chargeback?');
      expect(screen.getByTestId('acp-chat-transcript').textContent).toContain('Money returned to the buyer.');
      expect(box().value).toBe('');
    },
  );

  it.each([['ends with its screen', {}], ['is kept', { keepKey: 'exit-fail:/vault' }]])(
    'puts the message back in the box under the card when that start fails: a panel that %s', async (_name, props) => {
      await answeredThenExited(props);
      fireEvent.change(box(), { target: { value: 'And a chargeback?' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(count('initialize')).toBe(2));
      await act(async () => refuse('initialize', 'fetch failed'));
      await screen.findByTestId('acp-chat-error');
      await waitFor(() => expect(box().value).toBe('And a chargeback?'));
      expect(screen.getByTestId('acp-chat-transcript').textContent).toContain('Money returned to the buyer.');
      expect(count('initialize')).toBe(2);
    },
  );

  it('starts for a door\'s request too, once', async () => {
    const view = await answeredThenExited();
    view.rerenderPanel({ openingRequest: { text: 'Check the wiki.', nonce: 11 } });
    await reopenAtPrompt(2);
    expect(count('session/new')).toBe(1);
    expect(JSON.stringify(bridge.sent.findLast((m) => m.method === 'session/prompt'))).toContain('Check the wiki.');
  });
});

describe('a door pressed on a failed chat', () => {
  it('opens the same chat again and asks there, so the thread stays', async () => {
    const view = await bootSession();
    await startUserTurn('What is a refund?');
    await failWith('fetch failed');
    view.rerenderPanel({ openingRequest: { text: 'Check the wiki.', nonce: 12 } });
    await reopenAtPrompt(2);
    expect(count('session/new')).toBe(1);
    expect(screen.getByTestId('acp-chat-transcript').textContent).toContain('What is a refund?');
    expect(box().value).toBe('What is a refund?');
  });
});

describe('a door\'s request whose first start failed', () => {
  it('starts again as the first start would have, on the latest conversation', async () => {
    render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" resumeLatest openingRequest={{ text: 'Check the wiki.', nonce: 9 }} />);
    await waitFor(() => expect(count('initialize')).toBe(1));
    await act(async () => refuse('initialize', 'fetch failed'));
    await waitFor(() => expect(count('initialize')).toBe(2));
    await act(async () => replyTo('initialize', { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { list: {} } } }));
    await waitFor(() => expect(count('session/list')).toBe(1));
  });
});

describe('a Claude sign-in that ended', () => {
  async function failSignedOut() {
    await bootSession();
    await startUserTurn('What is a refund?');
    await failWith(AUTH);
  }

  it('leads to Agents for a sign-in made in Atlas, then reopens the chat once signed in there, sending nothing', async () => {
    answerNative(async () => 'app');
    await failSignedOut();
    await waitFor(() => expect(errorButtons()).toEqual(['connect-in-agents', 'acp-chat-error-retry']));
    expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.auth.hintApp trouble.auth.kept');
    expect(screen.queryByTestId('sign-in-ways')).toBeNull();
    act(() => announceAcpRuntimesChanged());
    act(() => announceAcpRuntimesChanged('codex-acp'));
    expect(count('initialize'), 'only this agent\'s sign-in opens it').toBe(1);
    act(() => announceAcpRuntimesChanged('claude-acp'));
    await reopenAt(2);
    expect(count('session/prompt')).toBe(1);
    expect(box().value).toBe('What is a refund?');
    expect(screen.queryByTestId('acp-chat-error')).toBeNull();
  });

  it('reopens once Agents finds a sign-in made in a terminal, and again only when it finds one again', async () => {
    answerNative(async () => 'app');
    await failSignedOut();
    act(() => announceAgentReady('codex-acp'));
    expect(count('initialize')).toBe(1);
    act(() => announceAgentReady('claude-acp'));
    await reopenAt(2);
    expect(count('session/prompt')).toBe(1);
    act(() => announceAgentReady('claude-acp'));
    expect(count('initialize'), 'a chat that is open stays as it is').toBe(2);
  });

  it('has the check lead to Agents too, and signs nobody in', async () => {
    answerNative(async () => 'computer');
    const answered = native.invoke!;
    native.invoke = async (command, args) => (command === 'acp_diagnose' ? [{ id: 'login', state: 'problem', fixable: true, blocked: false }] : answered(command, args));
    await failSignedOut();
    fireEvent.click(await screen.findByTestId('agent-doctor-scan'));
    expect(within(await screen.findByTestId('agent-doctor-check-login')).getByTestId('connect-in-agents')).toBeInTheDocument();
    expect(screen.queryByTestId('agent-doctor-fix-login')).toBeNull();
    expect(calls).not.toContain('acp_repair');
  });

  it('leads with Try again for a sign-in of the whole computer, and names no terminal', async () => {
    let answer!: (holder: string) => void;
    answerNative(() => new Promise((resolve) => { answer = resolve; }));
    await failSignedOut();
    await waitFor(() => expect(answer, 'the panel has asked who holds the sign-in').toBeTypeOf('function'));
    await act(async () => answer('computer'));
    expect(errorButtons()).toEqual(['acp-chat-error-retry', 'connect-in-agents']);
    expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.auth.hint trouble.auth.kept');
  });

  it('says what Reconnect ends, and what became of it', async () => {
    answerNative(async () => 'app');
    const answered = native.invoke!;
    native.invoke = async (command, args) => {
      if (command === 'acp_diagnose') return [{ id: 'login', state: 'ok', detail: 'app', fixable: false, blocked: false }];
      if (command === 'acp_reset_connection') throw { code: 'busy', folder: 'work/atlas' };
      return answered(command, args);
    };
    await failSignedOut();
    fireEvent.click(await screen.findByTestId('agent-doctor-scan'));
    expect((await screen.findByTestId('agent-doctor-reset-note')).textContent).toBe('resetNote');
    fireEvent.click(await screen.findByTestId('agent-doctor-reset'));
    await waitFor(() => expect(screen.getByTestId('agent-doctor-failure').dataset.resetError).toBe('busy'));
  });

  it('shows both while the answer is unknown, and moves neither under a hand', async () => {
    let answer!: (holder: string) => void;
    answerNative(() => new Promise((resolve) => { answer = resolve; }));
    await failSignedOut();
    const retryFirst = ['acp-chat-error-retry', 'connect-in-agents'];
    expect(errorButtons()).toEqual(retryFirst);
    fireEvent.pointerEnter(screen.getByTestId('acp-chat-error').parentElement!);
    await waitFor(() => expect(answer, 'the panel has asked who holds the sign-in').toBeTypeOf('function'));
    await act(async () => answer('app'));
    expect(errorButtons()).toEqual(retryFirst);
    fireEvent.pointerLeave(screen.getByTestId('acp-chat-error').parentElement!);
    await waitFor(() => expect(errorButtons()).toEqual([...retryFirst].reverse()));
  });

  it('asks whose sign-in it is on no other error', async () => {
    answerNative(async () => 'app');
    await bootSession();
    await startUserTurn('What is a refund?');
    await failWith('fetch failed');
    expect(calls).not.toContain('acp_setup_plan');
    expect(errorButtons()).toEqual(['acp-chat-error-retry']);
  });
});

describe('what a chat tells Agents of its sign-in', () => {
  it('is a refusal until an answer comes, which opening the chat again is not', async () => {
    noteSignIn('claude-acp', 'holds');
    const told = renderHook(() => useIsSignInRefused('claude-acp'));
    await bootSession();
    await startUserTurn('What is a refund?');
    await failWith('fetch failed');
    expect(told.result.current, 'no network says nothing of the sign-in').toBe(false);
    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await reopenAt(2);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(count('session/prompt')).toBe(2));
    await failWith(AUTH);
    expect(told.result.current).toBe(true);
    fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
    await reopenAt(3);
    expect(told.result.current).toBe(true);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(count('session/prompt')).toBe(3));
    await act(async () => { say('Money returned to the buyer.'); replyTo('session/prompt', { stopReason: 'end_turn' }); });
    await waitFor(() => expect(told.result.current).toBe(false));
  });
});

it('shows a command refused before the app was started again as denied, and one that failed as failed', async () => {
  await bootSession();
  await startUserTurn('Run both.');
  const command = (toolCallId: string, exitCode: number | null) => {
    const update = (told: Record<string, unknown>) => emit({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: { toolCallId, ...told } } });
    update({ sessionUpdate: 'tool_call', title: `run ${toolCallId}`, kind: 'execute', status: 'failed', rawInput: { command: `run ${toolCallId}` } });
    update({ sessionUpdate: 'tool_call_update', _meta: { terminal_exit: { exit_code: exitCode, signal: null, terminal_id: toolCallId } } });
  };
  act(() => { command('refused', null); command('broke', 1); });
  await waitFor(() => expect([...document.querySelectorAll<HTMLElement>('[data-tool-outcome]')].map((row) => row.dataset.toolOutcome)).toEqual(['declined', 'failed']));
});
