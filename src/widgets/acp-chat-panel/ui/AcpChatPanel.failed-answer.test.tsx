import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bootSession, bridge, emit, replyTo, resetPanelHarness, startUserTurn, waitFor } from '@/tests/helpers/acp-chat-panel-harness';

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

function answerNative(signIn: () => Promise<string>, repair: () => Promise<unknown> = async () => [{ id: 'login', state: 'ok' }]) {
  native.invoke = async (command) => {
    calls.push(command);
    if (command === 'acp_setup_plan') return { facts: { signIn: await signIn() } };
    if (command === 'acp_repair') return repair();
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

const errorButtons = () => [...screen.getByTestId('acp-chat-error').querySelectorAll('button')]
  .map((button) => button.dataset.testid)
  .filter((id) => id === 'acp-chat-error-retry' || id === 'acp-chat-error-sign-in');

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
    let kept = { text: '', prefillNonce: null as number | null };
    const draftStore = { read: () => kept, write: (draft: typeof kept) => { kept = draft; } };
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

  it('leads with Sign in for a sign-in made in Atlas, then reopens the chat by itself without sending', async () => {
    answerNative(async () => 'app');
    await failSignedOut();
    await waitFor(() => expect(errorButtons()).toEqual(['acp-chat-error-sign-in', 'acp-chat-error-retry']));
    expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.auth.hintApp trouble.auth.kept');
    fireEvent.click(screen.getByTestId('acp-chat-error-sign-in'));
    await reopenAt(2);
    expect(count('session/prompt')).toBe(1);
    expect(box().value).toBe('What is a refund?');
    expect(screen.queryByTestId('acp-chat-error')).toBeNull();

    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(count('session/prompt')).toBe(2));
    await failWith(AUTH);
    expect(screen.queryByTestId('agent-doctor'), 'the check the first sign-in ended with').toBeNull();
  });

  it('stays on the card when the sign-in did not finish', async () => {
    answerNative(async () => 'signed-out', () => Promise.reject(new Error('repair-failed:sign-in')));
    await failSignedOut();
    await waitFor(() => expect(errorButtons()[0]).toBe('acp-chat-error-sign-in'));
    fireEvent.click(screen.getByTestId('acp-chat-error-sign-in'));
    await screen.findByTestId('acp-chat-sign-in-failed');
    expect(count('initialize')).toBe(1);
    expect(errorButtons()).toHaveLength(2);
  });

  describe('given up in the browser', () => {
    /** As Rust does it: while the sign-in waits no chat finds one, and ending it ends the press that made it. */
    async function signInWaiting() {
      let end: (() => void) | null = null;
      answerNative(async () => 'terminal', () => new Promise((_, reject) => { end = () => reject(new Error('repair-failed:sign-in')); }));
      const answered = native.invoke!;
      native.invoke = async (command, args) => {
        if (command === 'acp_setup_stop_sign_in') end?.();
        return answered(command, args);
      };
      await failSignedOut();
      fireEvent.click(await screen.findByTestId('acp-chat-error-sign-in'));
      return screen.findByTestId('acp-chat-error-cancel-sign-in');
    }

    it('goes back to the card on Cancel, which is not a sign-in that failed', async () => {
      fireEvent.click(await signInWaiting());
      await waitFor(() => expect(screen.getByTestId('acp-chat-error-sign-in')).toBeEnabled());
      expect(calls.filter((command) => command === 'acp_setup_stop_sign_in')).toHaveLength(1);
      expect(screen.queryByTestId('acp-chat-error-cancel-sign-in')).toBeNull();
      expect(screen.queryByTestId('acp-chat-sign-in-failed')).toBeNull();
      expect(screen.queryByTestId('agent-doctor-failure')).toBeNull();
      expect(count('initialize'), 'a cancel starts nothing').toBe(1);
    });

    it('while it waits, leaves its own Cancel the one way out, and says that the chat goes on by itself', async () => {
      const cancel = await signInWaiting();
      const card = screen.getByTestId('acp-chat-error');
      const lit = [...card.querySelectorAll('button')].filter((button) => !button.disabled);
      expect(lit).toEqual([cancel]);
      expect(screen.getByTestId('acp-chat-error-retry')).toBeDisabled();
      expect(screen.queryByTestId('agent-doctor-scan')).toBeNull();
      expect(card.textContent).toContain('trouble.auth.kept');
      expect(card.textContent).not.toContain('trouble.auth.hint');
      expect(screen.getByTestId('acp-chat-sign-in-waiting')).toHaveTextContent('waiting');
      expect(screen.getByTestId('acp-chat-error-sign-in')).toHaveTextContent('doctor.signingIn');

      const answered = native.invoke!;
      native.invoke = (command, args) => (command === 'acp_setup_stop_sign_in' ? new Promise(() => undefined) : answered(command, args));
      fireEvent.click(cancel);
      expect(cancel).toBeDisabled();
      expect(screen.getByTestId('acp-chat-error-sign-in')).toHaveTextContent('trouble.auth.signIn');
      expect(screen.getByTestId('acp-chat-error-sign-in')).toBeDisabled();
      expect(screen.queryByTestId('acp-chat-sign-in-waiting')).toBeNull();
    });

    it('chats again with Cancel, then Try again', async () => {
      fireEvent.click(await signInWaiting());
      await waitFor(() => expect(screen.getByTestId('acp-chat-error-retry')).toBeEnabled());
      fireEvent.click(screen.getByTestId('acp-chat-error-retry'));
      await reopenAt(2);
      expect(screen.queryByTestId('acp-chat-error')).toBeNull();
      expect(box().value).toBe('What is a refund?');
    });

    it('ends a sign-in that waits on another screen before Try again starts the chat', async () => {
      answerNative(async () => 'terminal');
      const answered = native.invoke!;
      let end!: () => void;
      native.invoke = (command, args) => (command === 'acp_setup_stop_sign_in' ? new Promise((resolve) => { end = () => resolve(null); }) : answered(command, args));
      await failSignedOut();
      fireEvent.click(await screen.findByTestId('acp-chat-error-retry'));
      await waitFor(() => expect(screen.getByTestId('acp-chat-error-retry')).toBeDisabled());
      expect(count('initialize'), 'no chat finds a sign-in before it ended').toBe(1);
      await act(async () => end());
      await reopenAt(2);
    });

    it('goes on by itself after a sign-in pressed in the check on the card', async () => {
      answerNative(async () => 'terminal');
      const answered = native.invoke!;
      native.invoke = async (command, args) => (command === 'acp_diagnose' ? [{ id: 'login', state: 'problem', fixable: true, blocked: false }] : answered(command, args));
      await failSignedOut();
      fireEvent.click(await screen.findByTestId('agent-doctor-scan'));
      fireEvent.click(await screen.findByTestId('agent-doctor-fix-login'));
      await reopenAt(2);
    });

    it('still starts again when the sign-in could not be ended', async () => {
      answerNative(async () => 'terminal');
      const answered = native.invoke!;
      native.invoke = async (command, args) => {
        if (command === 'acp_setup_stop_sign_in') throw 'sign-in-still-running';
        return answered(command, args);
      };
      await failSignedOut();
      fireEvent.click(await screen.findByTestId('acp-chat-error-retry'));
      await reopenAt(2);
    });
  });

  it('leads with Try again for the terminal\'s sign-in', async () => {
    answerNative(async () => 'terminal');
    await failSignedOut();
    await waitFor(() => expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.auth.hintTerminal'));
    expect(errorButtons()).toEqual(['acp-chat-error-retry', 'acp-chat-error-sign-in']);
  });

  it('leads with Try again for a sign-in of the whole computer, and names no terminal', async () => {
    let answer!: (holder: string) => void;
    answerNative(() => new Promise((resolve) => { answer = resolve; }));
    await failSignedOut();
    await waitFor(() => expect(answer, 'the panel has asked who holds the sign-in').toBeTypeOf('function'));
    await act(async () => answer('computer'));
    expect(errorButtons()).toEqual(['acp-chat-error-retry', 'acp-chat-error-sign-in']);
    expect(screen.getByTestId('acp-chat-error').textContent).toContain('trouble.auth.hint trouble.auth.kept');
  });

  it('says what Reconnect ends, and what became of it after a sign-in that did not finish', async () => {
    answerNative(async () => 'app', () => Promise.reject(new Error('repair-failed:sign-in')));
    const answered = native.invoke!;
    native.invoke = async (command, args) => {
      if (command === 'acp_diagnose') return [{ id: 'login', state: 'ok', detail: 'app', fixable: false, blocked: false }];
      if (command === 'acp_reset_connection') throw { code: 'busy', folder: 'work/atlas' };
      return answered(command, args);
    };
    await failSignedOut();
    fireEvent.click(await screen.findByTestId('agent-doctor-scan'));
    expect((await screen.findByTestId('agent-doctor-reset-note')).textContent).toBe('resetNote');
    fireEvent.click(screen.getByTestId('acp-chat-error-sign-in'));
    await screen.findByTestId('acp-chat-sign-in-failed');
    fireEvent.click(await screen.findByTestId('agent-doctor-reset'));
    await waitFor(() => expect(screen.getByTestId('agent-doctor-failure').dataset.resetError).toBe('busy'));
    expect(screen.queryByTestId('acp-chat-sign-in-failed')).toBeNull();
  });

  it('shows both while the answer is unknown, and moves neither under a hand', async () => {
    let answer!: (holder: string) => void;
    answerNative(() => new Promise((resolve) => { answer = resolve; }));
    await failSignedOut();
    const retryFirst = ['acp-chat-error-retry', 'acp-chat-error-sign-in'];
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
