/**
 * What the panel says when a turn goes quiet, a session ends or the adapter fails.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bootSession,
  bridge,
  emit,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { TURN_SILENCE_LIMIT_MS } from '@/features/acp-session/model/turn-liveness';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('chat panel: honest about what it cannot do', () => {
  it('when the session ends it says so as a status and locks the composer', async () => {
    await bootSession();
    // An exit event arrives when the adapter dies. A protocol error stands in for it here.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '안녕' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
    emit({ jsonrpc: '2.0', id: call?.id, error: { code: -1, message: 'adapter died' } });

    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'error'),
    );
    expect(screen.getByTestId('acp-chat-error')).toHaveTextContent('adapter died');
    expect(screen.getByRole('textbox')).toBeDisabled();
  });

  /*
   * `prompt` has no timeout, so a turn that stopped answering must not look like a long
   * one: these two check that the panel says so and points at the way out.
   */
  it('when a turn is quiet for long it says so plainly and points to the way out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '지도 만들어줘' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      // The agent never answers, and never says anything either.
      expect(screen.queryByTestId('acp-chat-turn-silent')).toBeNull();
      expect(screen.getByTestId('acp-turn-work')).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000);
      await waitFor(() =>
        expect(screen.getByTestId('acp-chat-turn-silent')).toBeInTheDocument(),
      );
      // The way out has to be on screen next to the words that name the problem.
      expect(screen.getByTestId('acp-chat-stop')).toBeInTheDocument();
      expect(screen.queryByTestId('acp-turn-work')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a host that gives its own long turn six minutes says nothing at three, and says it after six', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession({ turnSilenceLimitMs: 6 * 60_000 });
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '자료 읽어줘' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));

      await vi.advanceTimersByTimeAsync(3 * 60_000);
      expect(screen.queryByTestId('acp-chat-turn-silent')).toBeNull();
      expect(screen.getByTestId('acp-turn-work')).toBeInTheDocument();

      await vi.advanceTimersByTimeAsync(3 * 60_000 + 6_000);
      await waitFor(() =>
        expect(screen.getByTestId('acp-chat-turn-silent')).toBeInTheDocument(),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  /*
   * ⚠️ Caught by this very fix's first outing in the installed rc.12 build: a permission card sat on
   * screen while the notice under it said the agent had gone quiet for three minutes. Updates do
   * stop while an answer is awaited -- but the person is the thing that has stopped, the card
   * already explains the wait, and telling somebody nothing is happening while they are the thing
   * not happening is worse than saying nothing.
   */
  it('while an approval card is up it is not called stalled even when quiet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '지도 만들어줘' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      emit(permissionRequest('/tmp/vault/a.md', 91));
      await waitFor(() =>
        expect(screen.getByTestId("acp-permission-card")).toBeInTheDocument(),
      );

      await vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000);
      expect(screen.queryByTestId('acp-chat-turn-silent')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not send an empty message', async () => {
    await bootSession();
    expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
  });

  it('ends the process when the screen goes away', async () => {
    await bootSession();
    cleanup();
    await waitFor(() => expect(bridge.stopped).toContain('acp-1-999'));
  });
});

describe('chat panel: errors are told in human words with a next step', () => {
  it('recognises that the login has lapsed and folds the original text away', async () => {
    await bootSession();
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '안녕' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() =>
      expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true),
    );

    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
    emit({
      jsonrpc: '2.0',
      id: call?.id,
      error: {
        code: -32603,
        message:
          'Internal error: Failed to authenticate: OAuth session expired and could not be refreshed',
        data: { errorKind: 'authentication_failed' },
      },
    });

    const alert = await screen.findByTestId('acp-chat-error');
    // Which branch it was read as stays on screen — so it can be checked from outside.
    expect(alert.dataset.trouble).toBe('auth');
    // The human-readable title and **what to do** come from that branch's key.
    expect(alert.textContent).toContain('trouble.auth.title');
    expect(alert.textContent).toContain('trouble.auth.hint');
    // The original is not discarded but folded away.
    const details = alert.querySelector('details');
    expect(details).toBeTruthy();
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.textContent).toContain('authentication_failed');
  });

  it('does not report the same failure twice, and skips the original text the adapter also sent as a message', async () => {
    /*
     * The adapter also sends the error text as a `session/update` message;
     * it must not render outside the card.
     */
    await bootSession();
    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '안녕' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() =>
      expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true),
    );

    const echo = 'Failed to authenticate: OAuth session expired and could not be refreshed';
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's-1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: echo },
        },
      },
    });
    await screen.findByText(echo);

    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
    emit({
      jsonrpc: '2.0',
      id: call?.id,
      error: {
        code: -32603,
        message: `Internal error: ${echo}`,
        data: { errorKind: 'authentication_failed' },
      },
    });

    const alert = await screen.findByTestId('acp-chat-error');
    // The original survives only inside the folded "Details".
    expect(alert.textContent).toContain('authentication_failed');
    const transcript = screen.getByTestId('acp-chat-panel');
    const outsideAlert = [...transcript.querySelectorAll('*')].filter(
      (element) => element.textContent === echo && !alert.contains(element),
    );
    expect(outsideAlert, 'the English original appears again outside the card').toHaveLength(0);
  });

  it('recognises a death from a broken npx cache even when the error string says nothing (real machine, 2026-08-19)', async () => {
    /* The error is only `acp session closed` with the clue in stderr; it must read as the install branch. */
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    // The three measured stderr lines.
    bridge.stderr?.('npm error code ENOENT');
    bridge.stderr?.('npm error path /Users/me/.npm/_npx/8757e2301903ae53/package.json');
    bridge.stderr?.("npm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open '/Users/me/.npm/_npx/8757e2301903ae53/package.json'");
    // npx dies → the initialize wait ends as `acp session closed`.
    bridge.exit?.(1);

    const alert = await screen.findByTestId('acp-chat-error');
    expect(alert.dataset.trouble).toBe('install');
    expect(alert.textContent).toContain('trouble.install.title');
    expect(alert.textContent).toContain('trouble.install.hint');
    // The original and the stderr clues survive inside the folded "Details".
    const details = alert.querySelector('details');
    expect(details?.hasAttribute('open')).toBe(false);
    expect(details?.textContent).toContain('acp session closed');
    expect(details?.textContent).toContain('_npx/8757e2301903ae53');
  });

  it('the card provides the very action it asked for, and retry really starts a new session', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    const handshakes = () => bridge.sent.filter((m) => m.method === 'initialize').length;
    const before = handshakes();
    bridge.stderr?.('npm error enoent Could not read package.json');
    bridge.exit?.(1);

    const alert = await screen.findByTestId('acp-chat-error');
    const retry = alert.querySelector<HTMLButtonElement>('[data-testid="acp-chat-error-retry"]');
    expect(retry, 'the error card does not offer retry').not.toBeNull();
    fireEvent.click(retry as HTMLButtonElement);
    await waitFor(() =>
      expect(
        handshakes(),
        '「다시 시도」가 새 악수를 시작하지 않았다',
      ).toBeGreaterThan(before),
    );
  });

  describe.each([
    {
      name: 'a usage limit with one tool',
      message: 'session limit reached (429)',
      runtimes: [{ id: 'claude-acp', label: 'Claude Code' }],
      kind: 'limit',
      hint: 'trouble.limit.hintOnlyTool',
      retry: true,
      agentsLink: false,
      pickers: 0,
    },
    {
      name: 'a usage limit with two tools',
      message: 'session limit reached (429)',
      runtimes: [
        { id: 'claude-acp', label: 'Claude Code' },
        { id: 'codex-acp', label: 'Codex' },
      ],
      kind: 'limit',
      hint: 'trouble.limit.hint',
      retry: true,
      agentsLink: false,
      pickers: 1,
    },
    {
      name: 'a launch failure',
      message: 'spawn npx ENOENT',
      runtimes: [{ id: 'claude-acp', label: 'Claude Code' }],
      kind: 'launch',
      hint: 'trouble.launch.hint',
      retry: false,
      agentsLink: true,
      pickers: 0,
    },
    {
      name: 'a network failure',
      message: 'fetch failed: ECONNREFUSED',
      runtimes: [{ id: 'claude-acp', label: 'Claude Code' }],
      kind: 'network',
      hint: 'trouble.network.hint',
      retry: true,
      agentsLink: false,
      pickers: 0,
    },
  ])('the error card for $name', ({ message, runtimes, kind, hint, retry, agentsLink, pickers }) => {
    it('offers only the next steps it can take', async () => {
      await bootSession({ runtimes, onRuntimeChange: () => {} });
      fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: 'hi' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
      const call = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
      emit({ jsonrpc: '2.0', id: call?.id, error: { code: -32603, message } });

      const card = await screen.findByTestId('acp-chat-error');
      expect(card.dataset.trouble).toBe(kind);
      expect(within(card).getByText(hint, { exact: true })).toBeTruthy();
      if (hint !== 'trouble.limit.hintOnlyTool') {
        expect(within(card).queryByText('trouble.limit.hintOnlyTool', { exact: true })).toBeNull();
      }
      expect(within(card).queryAllByTestId('acp-chat-error-retry')).toHaveLength(retry ? 1 : 0);
      const door = within(card).queryAllByTestId('acp-chat-error-agents');
      expect(door).toHaveLength(agentsLink ? 1 : 0);
      if (agentsLink) expect(door[0]).toHaveAttribute('href', expect.stringMatching(/\/agents/));
      expect(screen.queryAllByTestId('acp-chat-runtime')).toHaveLength(pickers);
    });
  });
});

describe('dying while answering and being fully finished are different statements', () => {
  it('dying while a turn is running says exactly that', async () => {
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '봐줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking'),
    );

    bridge.exit?.(1);

    /*
     * ⚠️ The final state is `error`, not `exited` — the in-flight call is rejected
     * alongside and that side wins (measured). So it is **not decided by state**; it
     * checks whether the screen said so. What matters to the user is not the state's
     * name but the sentence 「what you received is all of it」.
     */
    await waitFor(() => {
      const said = [...document.querySelectorAll('[data-acp-entry="notice"]')].map((n) =>
        n.getAttribute('data-notice'),
      );
      expect(said, 'it died while answering but the screen says nothing').toContain('died-mid-turn');
    });
  });

  it('names the mode the tool moved this conversation into', async () => {
    /*
     * The sentence has to point at something the person can find in the tool itself, so the mode id
     * travels into the copy verbatim. Without the mode in the interpolation the line reads as a
     * general warning and the reader has no way to tell which mode to leave.
     *
     * `mcpServers` here carries no `OATLAS_WRITE_CONSENT`, which is the real shape for a
     * config-isolated runtime — so the variant without the server-checkpoint promise is the one
     * that must render.
     */
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', {
      sessionId: 's-1',
      modes: {
        currentModeId: 'acceptEdits',
        availableModes: [
          { id: 'default', name: 'Manual', _meta: { kind: 'standard' } },
          { id: 'acceptEdits', name: 'Accept edits', _meta: { kind: 'standard' } },
        ],
      },
    });

    await waitFor(() => {
      const said = [...document.querySelectorAll('[data-acp-entry="notice"]')].map((n) =>
        n.getAttribute('data-notice'),
      );
      expect(said, 'the conversation opened without the gate and said nothing').toContain(
        'mode-moved',
      );
    });
    expect(screen.getByText('notice.modeMoved:{"mode":"acceptEdits"}')).toBeInTheDocument();
    // The server-checkpoint promise is not made where the checkpoint is switched off.
    expect(screen.queryByText(/notice\.modeMovedServerGate/)).toBeNull();
    // And `gate-off` keeps its own job rather than being borrowed for this.
    expect(screen.queryByText('notice.gateOff')).toBeNull();
  });

  it.each([false, true])('states profile uncertainty with server consent %s', async (serverGate) => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault"
      mcpServers={[{ name: 'atlas-vault', env: serverGate ? [{ name: 'OATLAS_WRITE_CONSENT', value: 'on' }] : [] }]} />);
    await waitFor(() => expect(bridge.sent.some(m => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some(m => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1', modes: {
      currentModeId: 'permission-profile:local', availableModes: [{ id: 'default', name: 'Manual' }],
    } });
    const key = serverGate ? 'notice.profileModeMovedServerGate' : 'notice.profileModeMoved';
    await waitFor(() => expect(screen.getByText(`${key}:{"mode":"permission-profile:local"}`)).toBeInTheDocument());
    expect(screen.queryByText(/notice\.modeMoved/)).toBeNull();
  });

  it('dying while no turn is running does not say that, so no event is invented', async () => {
    await bootSession();
    bridge.exit?.(0);
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'exited'),
    );
    const said = [...document.querySelectorAll('[data-acp-entry="notice"]')].map((n) =>
      n.getAttribute('data-notice'),
    );
    expect(said).not.toContain('died-mid-turn');
  });
});
