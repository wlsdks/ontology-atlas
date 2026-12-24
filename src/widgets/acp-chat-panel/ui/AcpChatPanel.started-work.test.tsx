/**
 * What an agent was asked to start (a server, a long command) ends with the agent's process. A
 * conversation at rest whose screen is left keeps its agent while that still runs, and New chat asks
 * before it ends one. The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bridge,
  emit,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';

import { keptPanels } from '../model/kept-panels';
import { ToastProvider } from '@/shared/ui';

import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

const PROJECT = 'project:/vault:claude-acp';

function App({ seat, vaultRoot = '/vault' }: { seat: string | null; vaultRoot?: string }) {
  return (
    <ToastProvider>
      <AcpChatPanelKeeper />
      {seat ? (
        <AcpChatPanel
          key={seat}
          keepKey={seat}
          runtimeId="claude-acp"
          runtimeLabel="Claude Code"
          vaultRoot={vaultRoot}
          mcpServers={[{ name: 'atlas-vault' }]}
          resumeLatest={false}
        />
      ) : null}
    </ToastProvider>
  );
}

const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);
/** Lets every promise and effect a change set off run out, where the claim is that nothing happens. */
const settled = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); });

/** A conversation, ready, with one finished turn. */
async function bootAtRest() {
  const view = render(<App seat={PROJECT} />);
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
  replyTo('session/new', { sessionId: 's-1' });
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  await startUserTurn('Start the dev server.');
  act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  return view;
}

/** One finished tool call of the turn at hand. */
const ran = (title: string, kind: string) => act(() => emit({
  jsonrpc: '2.0', method: 'session/update',
  params: { update: { sessionUpdate: 'tool_call', toolCallId: `t-${title}`, title, kind, status: 'completed', rawInput: { command: title } } },
}));

/** Under fake timers a message is drawn on the clock's next beat. */
const messageDrawn = () => act(() => vi.advanceTimersByTimeAsync(100));

const TEN_MINUTES = 10 * 60_000;
const ended = () => bridge.stopped.length;
const toldEnded = () => screen.queryAllByText('leaving.ended').length;
const toldPerhaps = () => screen.queryAllByText('leaving.endedPerhaps').length;

afterEach(async () => {
  vi.useRealTimers();
  bridge.leftRunning = false;
  toast.dismiss();
  await resetPanelHarness();
});

describe('a conversation at rest whose screen is left', () => {
  it('keeps its agent while something it started still runs', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    view.rerender(<App seat={null} />);
    await settled();
    expect(bridge.stopped, 'the agent ended, and the server it started with it').toEqual([]);
    view.rerender(<App seat={PROJECT} />);
    await settled();
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('Start the dev server.');
    expect(bridge.starts, 'the same agent').toBe(1);
  });

  it('ends its agent at once when nothing it started runs', async () => {
    const view = await bootAtRest();
    view.rerender(<App seat={null} />);
    await settled();
    expect(ended()).toBe(1);
    expect(keptPanels.read()).toEqual([]);
    expect(toldEnded()).toBe(0);
  });

  it('ends its agent ten minutes after a look that found nothing running any more', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    vi.useFakeTimers();
    view.rerender(<App seat={null} />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES));
    expect(ended(), 'it still runs').toBe(0);
    bridge.leftRunning = false;
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES));
    expect(ended()).toBe(1);
    expect(keptPanels.read()).toEqual([]);
  });

  it('keeps asking about a command it knew to run when one read fails', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    vi.useFakeTimers();
    view.rerender(<App seat={null} />);
    await settled();
    bridge.leftRunning = null;
    await act(() => vi.advanceTimersByTimeAsync(2 * TEN_MINUTES));
    expect(ended(), 'a failed read ended a server known to run').toBe(0);
    bridge.leftRunning = false;
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES));
    expect(ended()).toBe(1);
    await messageDrawn();
    expect(toldEnded() + toldPerhaps()).toBe(0);
  });

  it('ends its agent at once where the app cannot tell what runs, when that agent ran no command', async () => {
    const view = await bootAtRest();
    ran('mcp__atlas-vault__add_concept', 'other');
    ran('Read notes.md', 'read');
    bridge.leftRunning = null;
    view.rerender(<App seat={null} />);
    await settled();
    expect(ended()).toBe(1);
    expect(toldPerhaps()).toBe(0);
  });

  it('ends its agent after ten minutes where the app cannot tell what runs, and says what may have ended', async () => {
    const view = await bootAtRest();
    ran('pnpm dev', 'execute');
    bridge.leftRunning = null;
    vi.useFakeTimers();
    view.rerender(<App seat={null} />);
    await settled();
    await act(() => vi.advanceTimersByTimeAsync(TEN_MINUTES - 1));
    expect(ended()).toBe(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(ended()).toBe(1);
    await messageDrawn();
    expect(toldPerhaps()).toBe(1);
  });

  it('leaves nothing behind when its agent died in the middle of a turn', async () => {
    const view = await bootAtRest();
    await startUserTurn('Run the checks.');
    act(() => bridge.exit?.(1));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'exited'));
    view.rerender(<App seat={null} />);
    await settled();
    expect(keptPanels.read().map(({ key }) => key), 'the panel of a dead agent stays').toEqual([]);
  });

  it('goes on beside a conversation of another folder', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    view.rerender(<App seat="project:/other:claude-acp" vaultRoot="/other" />);
    await waitFor(() => expect(bridge.starts).toBe(2));
    await settled();
    expect(ended()).toBe(0);
  });

  it('ends for a conversation of its own folder, and says that what it started ended too', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    view.rerender(<App seat="library:/vault:claude-acp" />);
    await waitFor(() => expect(ended()).toBe(1));
    expect(toldEnded()).toBe(1);
  });

  it('ends for a conversation of its own folder, and says what may have ended where the app cannot tell', async () => {
    const view = await bootAtRest();
    ran('pnpm dev', 'execute');
    bridge.leftRunning = null;
    view.rerender(<App seat="library:/vault:claude-acp" />);
    await waitFor(() => expect(ended()).toBe(1));
    expect(toldEnded()).toBe(0);
    expect(toldPerhaps()).toBe(1);
  });
});

describe('leaving a conversation for another one', () => {
  const asked = () => screen.queryByTestId('acp-leave-question');
  const pressNewChat = async () => {
    fireEvent.click(screen.getByTestId('acp-chat-new'));
    await settled();
  };

  it('asks before it ends an agent at work, and ends it once the person says so', async () => {
    await bootAtRest();
    await startUserTurn('Run the checks.');
    await pressNewChat();
    expect(bridge.stopped, 'the working agent ended at the press').toEqual([]);
    expect(asked()).toHaveTextContent('working');
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
    await waitFor(() => expect(asked()).toBeNull());
  });

  it('asks before it ends an agent that waits for an answer, and keeps the card for the person who stays', async () => {
    await bootAtRest();
    await startUserTurn('Write the note.');
    emit(permissionRequest('/somewhere/else.md', 91));
    await screen.findByTestId('acp-permission-card');
    await pressNewChat();
    expect(bridge.stopped, 'the waiting agent ended at the press').toEqual([]);
    expect(asked()).toHaveTextContent('waiting');
    fireEvent.click(screen.getByText('stay'));
    await waitFor(() => expect(asked()).toBeNull());
    expect(ended()).toBe(0);
    expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument();
  });

  it('asks before it ends an agent at rest that left a command running, and does not repeat that it ended', async () => {
    await bootAtRest();
    bridge.leftRunning = true;
    await pressNewChat();
    expect(ended()).toBe(0);
    expect(asked()).toHaveTextContent('running');
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(toldEnded()).toBe(0);
  });

  it('asks where the app cannot tell what runs, without saying that something does', async () => {
    await bootAtRest();
    ran('pnpm dev', 'execute');
    bridge.leftRunning = null;
    await pressNewChat();
    expect(ended(), 'the agent ended at the press').toBe(0);
    expect(asked()).toHaveTextContent('perhaps');
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(toldEnded() + toldPerhaps()).toBe(0);
  });

  it('starts the new conversation at the press where the app cannot tell, when that agent ran no command', async () => {
    await bootAtRest();
    ran('Read notes.md', 'read');
    bridge.leftRunning = null;
    await pressNewChat();
    expect(asked()).toBeNull();
    await waitFor(() => expect(bridge.starts).toBe(2));
  });

  it('starts the new conversation at the press when nothing would end with the old one', async () => {
    await bootAtRest();
    await pressNewChat();
    expect(asked()).toBeNull();
    await waitFor(() => expect(bridge.starts).toBe(2));
  });
});
