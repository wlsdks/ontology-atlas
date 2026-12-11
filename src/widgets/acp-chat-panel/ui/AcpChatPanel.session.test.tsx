/**
 * The conversation as a session: history, resuming, one adapter at a time, stopping a start and
 * kept turns.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bootSession,
  bridge,
  emit,
  replyTo,
  resetPanelHarness,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('chat panel: managed like a chat room', () => {
  /** Imitate a `session/list` response, mixing in another folder's — that is what really happens. */
  function replyToList() {
    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/list');
    if (!call) return false;
    emit({
      jsonrpc: '2.0',
      id: call.id,
      result: {
        sessions: [
          { sessionId: 's-old', cwd: '/vault', title: '어제 하던 정리', updatedAt: null },
          { sessionId: 's-other', cwd: '/somewhere/else', title: '남의 폴더 작업', updatedAt: null },
        ],
      },
    });
    return true;
  }

  it('with past conversations a list door appears, holding only conversations from this folder', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));

    const historyButton = await screen.findByTestId('acp-chat-history');
    fireEvent.click(historyButton);

    const items = await screen.findAllByTestId('acp-chat-history-item');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-session-id', 's-old');
    // A title from a folder that was not opened being on screen is the defect.
    expect(screen.queryByText('남의 폴더 작업')).toBeNull();
  });

  it('closes with Esc, since every other surface in this app does', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));
    fireEvent.click(await screen.findByTestId('acp-chat-history'));
    expect(await screen.findByTestId('acp-chat-history-scrim')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByTestId('acp-chat-history-scrim')).toBeNull());
  });

  it('choosing a past conversation resumes it', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));
    fireEvent.click(await screen.findByTestId('acp-chat-history'));
    const before = bridge.sent.filter((m) => m.method === 'initialize').length;
    fireEvent.click((await screen.findAllByTestId('acp-chat-history-item'))[0]);

    /*
     * Switching conversations **relaunches the process first**, so there is another
     * handshake (`initialize`) and nothing else arrives until it is answered. Without
     * imitating that round trip, the check reports 「it never came」 when in fact we
     * never answered.
     */
    await waitFor(() =>
      expect(bridge.sent.filter((m) => m.method === 'initialize').length).toBe(before + 1),
    );
    replyTo('initialize', { protocolVersion: 1 });

    // And it **resumes** that conversation rather than creating a new one.
    await waitFor(() => {
      const load = [...bridge.sent].reverse().find((m) => m.method === 'session/load');
      expect(load).toBeTruthy();
      expect((load?.params as { sessionId?: string })?.sessionId).toBe('s-old');
    });
    expect(
      [...bridge.sent].reverse().findIndex((m) => m.method === 'session/load'),
      '이어 받는 자리에서 새 대화를 만들면 지난 맥락이 사라진다',
    ).toBeLessThan([...bridge.sent].reverse().findIndex((m) => m.method === 'session/new'));
  });

  it('with no past conversations no list door is made', async () => {
    await bootSession();
    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/list');
    emit({ jsonrpc: '2.0', id: call?.id, result: { sessions: [] } });
    // No reason to show a first-time user a button that is always empty.
    await waitFor(() => expect(screen.getByTestId('acp-chat-new')).toBeInTheDocument());
    expect(screen.queryByTestId('acp-chat-history')).toBeNull();
  });

  it('new conversation clears the history and opens fresh', async () => {
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '먼저 한 말' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByText('먼저 한 말')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('acp-chat-new'));
    await waitFor(() => expect(screen.queryByText('먼저 한 말')).toBeNull());
    // It opens a new one rather than resuming.
    expect(bridge.sent.filter((m) => m.method === 'session/load')).toHaveLength(0);
  });
});

describe('chat panel: never starts two adapters', () => {
  /**
   * The lock was a single `clientRef`, set only after the process launches; a second call in between
   * would start another adapter and strand the first, so only one session may open.
   */
  it('opens only one session even when called again while starting', async () => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" />);

    // Wait until the first handshake goes out — that moment is 「launching」.
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    const initializes = bridge.sent.filter((m) => m.method === 'initialize').length;
    expect(initializes, 'two handshakes during startup would mean two processes').toBe(1);

    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    // There has to be only one session too.
    expect(bridge.sent.filter((m) => m.method === 'session/new')).toHaveLength(1);
  });

  it('does not start again when a new array arrives on every render', async () => {
    /*
     * That was one of this defect's triggers — a parent rebuilding `mcpServers` every
     * render changes the hook's `start` identity, and the effect watching it re-runs.
     * The caller was fixed too (useMemo), but **being blocked here is the contract**.
     */
    const { rerender } = render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));

    for (let i = 0; i < 3; i += 1) {
      rerender(
        <AcpChatPanel
          resumeLatest={false}
          runtimeId="claude-acp"
          runtimeLabel="Claude Agent"
          vaultRoot="/vault"
          mcpServers={[{ name: 'atlas-vault' }]}
        />,
      );
    }
    expect(bridge.sent.filter((m) => m.method === 'initialize')).toHaveLength(1);
  });
});

describe('chat panel: what floats must float', () => {
  function replyToList() {
    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/list');
    if (!call) return false;
    emit({
      jsonrpc: '2.0',
      id: call.id,
      result: {
        sessions: [
          { sessionId: 's-old', cwd: '/vault', title: '어제 하던 정리', updatedAt: '2026-08-15T09:00:00Z' },
        ],
      },
    });
    return true;
  }

  it('the list does not push the flow and floats over it instead', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));
    fireEvent.click(await screen.findByTestId('acp-chat-history'));

    const list = await screen.findByTestId('acp-chat-history-list');
    // Some ancestor has to be out of the flow (`absolute`).
    const floating = list.closest('.absolute');
    expect(floating, 'a list inside the flow pushes the conversation away when opened').not.toBeNull();
  });

  it('has a scrim and closes when anywhere is pressed', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));
    fireEvent.click(await screen.findByTestId('acp-chat-history'));

    const scrim = await screen.findByTestId('acp-chat-history-scrim');
    fireEvent.click(scrim);
    await waitFor(() => expect(screen.queryByTestId('acp-chat-history-scrim')).toBeNull());
  });

  it('shows when a conversation took place, without discarding a value already received', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));
    fireEvent.click(await screen.findByTestId('acp-chat-history'));

    const item = await screen.findByTestId('acp-chat-history-item');
    expect(item.textContent).toContain('어제 하던 정리');
    // The time is the basis for choosing among conversations with similar titles.
    expect(item.textContent, 'without a date there is no telling which to pick').toMatch(/2026/);
  });
});

describe('reopening the panel — the folder\'s latest conversation, not a blank one', () => {
  /** Boots with `resumeLatest`, answering `session/list` with these rows. */
  async function bootResuming(sessions: unknown[]) {
    const view = render(
      <AcpChatPanel
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        resumeLatest
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/list')).toBe(true));
    replyTo('session/list', { sessions });
    return view;
  }

  it('loads the newest conversation in this folder and never opens a new one', async () => {
    await bootResuming([
      { sessionId: 's-old', cwd: '/vault', title: 'Yesterday', updatedAt: '2026-09-06T09:00:00.000Z' },
      { sessionId: 's-new', cwd: '/vault', title: 'Last night', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(true));
    const load = bridge.sent.find((m) => m.method === 'session/load');
    expect((load?.params as { sessionId?: string }).sessionId).toBe('s-new');
    replyTo('session/load', { sessionId: 's-new' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(false);
  });

  it('reaches the other conversations at once — the history door does not wait for a turn', async () => {
    await bootResuming([
      { sessionId: 's-old', cwd: '/vault', title: 'Yesterday', updatedAt: '2026-09-06T09:00:00.000Z' },
      { sessionId: 's-new', cwd: '/vault', title: 'Last night', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(true));
    replyTo('session/load', { sessionId: 's-new' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    fireEvent.click(screen.getByTestId('acp-chat-history'));
    const rows = await screen.findAllByTestId('acp-chat-history-item');
    // Newest first, so the row a person reads as "the one I was in" is the one that opened.
    expect(rows.map((row) => row.getAttribute('data-session-id'))).toEqual(['s-new', 's-old']);
  });

  it('opens a new conversation when this folder has none — a first run is not a failure', async () => {
    await bootResuming([]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(false);
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
  });

  it('opens a new conversation when the adapter refuses to load the old one', async () => {
    await bootResuming([
      { sessionId: 's-gone', cwd: '/vault', title: 'Deleted since', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(true));
    const load = bridge.sent.find((m) => m.method === 'session/load');
    emit({ jsonrpc: '2.0', id: load?.id, error: { code: -32603, message: 'no such session' } });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
  });

  it('leaves a conversation from another folder alone', async () => {
    await bootResuming([
      { sessionId: 's-elsewhere', cwd: '/other', title: 'Another repository', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(false);
  });

  it('means new when a person presses New conversation', async () => {
    await bootResuming([
      { sessionId: 's-new', cwd: '/vault', title: 'Last night', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(true));
    replyTo('session/load', { sessionId: 's-new' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    bridge.sent = [];
    fireEvent.click(screen.getByTestId('acp-chat-new'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    // The automatic resume steps aside: no list is consulted and no old conversation is loaded.
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(false);
  });
});

describe('AcpChatPanel — a connection that never finishes starting', () => {
  const props = {
    runtimeId: 'claude-acp',
    runtimeLabel: 'Claude Code',
    vaultRoot: '/vault',
    mcpServers: [{ name: 'atlas-vault' }],
    resumeLatest: false,
  } satisfies ComponentProps<typeof AcpChatPanel>;

  it('offers Stop while the tool starts, and stopping keeps the draft and offers Connect again', async () => {
    bridge.hangStart = true;
    render(<AcpChatPanel {...props} />);
    await waitFor(() => expect(bridge.starts).toBe(1));
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'starting');
    expect(screen.queryByTestId('acp-chat-stop')).toBeNull();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Summarise the budget page' } });
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));

    expect(await screen.findByTestId('acp-connect-stopped')).toHaveTextContent('connectStopped.title');
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'stopped');
    expect(screen.queryByTestId('acp-starting')).toBeNull();
    expect(screen.queryByTestId('acp-chat-stop-connecting')).toBeNull();
    // Nothing was sent and nothing was lost: the draft is still in the box it was typed into.
    expect(screen.getByRole('textbox')).toHaveValue('Summarise the budget page');
    expect(screen.getByTestId('acp-chat-send')).toBeDisabled();
    // New chat is a way back too, now that nothing is starting.
    expect(screen.getByTestId('acp-chat-new')).not.toBeDisabled();

    fireEvent.click(screen.getByTestId('acp-connect-again'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(screen.queryByTestId('acp-connect-stopped')).toBeNull();
    expect(await screen.findByTestId('acp-starting')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('Summarise the budget page');
  });

  it('stops the process a start had already launched', async () => {
    render(<AcpChatPanel {...props} />);
    // The process is up and the handshake is waiting on an answer that never comes.
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));
    await waitFor(() => expect(bridge.stopped).toContain('acp-1-999'));
    expect(await screen.findByTestId('acp-connect-stopped')).toBeInTheDocument();
  });

  it('stays stopped when its host puts the dock away and opens it again', async () => {
    bridge.hangStart = true;
    const view = render(<AcpChatPanel {...props} sessionEnabled />);
    await waitFor(() => expect(bridge.starts).toBe(1));
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));
    await screen.findByTestId('acp-connect-stopped');

    // The Library's dock: shut (the session is disabled, the panel stays mounted), then opened.
    view.rerender(<AcpChatPanel {...props} sessionEnabled={false} />);
    view.rerender(<AcpChatPanel {...props} sessionEnabled />);

    expect(screen.getByTestId('acp-connect-stopped')).toBeInTheDocument();
    expect(bridge.starts).toBe(1);
  });

  it('connects again when a door brings a new request after the stop', async () => {
    bridge.hangStart = true;
    const view = render(<AcpChatPanel {...props} openingRequest={{ text: 'Compile the wiki', nonce: 1 }} />);
    await waitFor(() => expect(bridge.starts).toBe(1));
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));
    await screen.findByTestId('acp-connect-stopped');
    // The request that was waiting when Stop was pressed does not restart it on its own.
    expect(bridge.starts).toBe(1);

    view.rerender(<AcpChatPanel {...props} openingRequest={{ text: 'Check the page format', nonce: 2 }} />);
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(screen.queryByTestId('acp-connect-stopped')).toBeNull();
  });
});

describe('a conversation that is not kept, while a kept turn writes in its folder', () => {
  afterEach(() => keptPanels.reset());

  it('starts no agent until that turn ends', async () => {
    const stop = vi.fn();
    keptPanels.seat('library:/vault:claude-acp', { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', parksTurns: 'chosen', resumeLatest: false });
    const report = keptPanels.busyReporter('library:/vault:claude-acp');
    act(() => report(true, false, true, stop));
    const startsBefore = bridge.starts;

    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} />);
    expect(screen.getByTestId('acp-folder-busy')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(bridge.starts).toBe(startsBefore);

    act(() => report(false));
    await waitFor(() => expect(bridge.starts).toBe(startsBefore + 1));
  });
});
