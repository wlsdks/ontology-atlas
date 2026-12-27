/**
 * What an agent was asked to start (a server, a long command) ends with the agent's process. A
 * conversation at rest whose screen is left keeps its agent while that still runs, and New chat asks
 * before it ends one. The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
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

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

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
async function bootAtRest(app = <App seat={PROJECT} />) {
  const view = render(app);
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
  await resetPanelHarness();
  // After the panels are gone: one that goes may say what ended with it.
  toast.dismiss();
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
});

describe('a conversation of another screen in the same folder', () => {
  const LIBRARY = 'library:/vault:claude-acp';
  const card = () => screen.queryByTestId('acp-folder-busy');
  const openLibrary = async (view: Awaited<ReturnType<typeof bootAtRest>>) => {
    view.rerender(<App seat={LIBRARY} />);
    await settled();
  };

  it('starts no agent while a command of the first one runs, and starts once the person ends it there', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    await openLibrary(view);
    expect(ended(), 'opening the chat elsewhere ended a running server').toBe(0);
    expect(bridge.starts, 'a second agent in the folder').toBe(1);
    expect(card()).toHaveTextContent('folderRunning');
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
    expect(card()).toBeNull();
    expect(toldEnded(), 'the person ended it themselves').toBe(0);
  });

  it('shows one Stop, and does not say that it connects, while it waits', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    await openLibrary(view);
    const dock = within(card()!.closest<HTMLElement>('[data-testid="acp-chat-panel"]')!);
    expect(dock.queryByTestId('acp-chat-stop-connecting'), 'a second Stop that answers no press').toBeNull();
    expect(dock.queryByTestId('acp-status-words')).toBeNull();
  });

  it('gives the first one back as it was to the person who returns to it', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    await openLibrary(view);
    view.rerender(<App seat={PROJECT} />);
    await settled();
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('Start the dev server.');
    expect([ended(), bridge.starts]).toEqual([0, 1]);
  });

  it('says so without claiming that a command runs where the app cannot tell', async () => {
    const view = await bootAtRest();
    ran('pnpm dev', 'execute');
    bridge.leftRunning = null;
    await openLibrary(view);
    expect([ended(), bridge.starts]).toEqual([0, 1]);
    expect(card()).toHaveTextContent('folderPerhaps');
  });

  it('starts by itself when that command ends, within seconds', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    vi.useFakeTimers();
    await openLibrary(view);
    expect(card()).toHaveTextContent('folderRunning');
    bridge.leftRunning = false;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect([ended(), bridge.starts]).toEqual([1, 2]);
    expect(card()).toBeNull();
  });

  it('starts once the first one has ended, with nothing to say, when nothing of it runs', async () => {
    const view = await bootAtRest();
    const order: string[] = [];
    const stop = keptPanels.subscribe(() => order.push(card() ? 'card' : `${ended()}:${bridge.starts}`));
    await openLibrary(view);
    stop();
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
    expect(order).not.toContain('card');
    expect(order, 'the second agent started before the first was told to end').not.toContain('0:2');
  });

  it('waits for an answer under way there, and starts once it is written', async () => {
    const view = await bootAtRest();
    await startUserTurn('Run the checks.');
    await openLibrary(view);
    expect(ended(), 'opening the chat elsewhere cut an answer off').toBe(0);
    expect(bridge.starts).toBe(1);
    expect(card()).toHaveTextContent('folderBusy');
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
  });

  it('says next that a command runs when the answer it waited for left one', async () => {
    const view = await bootAtRest();
    await startUserTurn('Start the dev server again.');
    bridge.leftRunning = true;
    await openLibrary(view);
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(card()).toHaveTextContent('folderRunning'));
    expect([ended(), bridge.starts]).toEqual([0, 1]);
  });
});

describe('what the person sends in a chat that waits for the folder', () => {
  const LIBRARY = 'library:/vault:claude-acp';
  const panel = () => within(screen.getAllByTestId('acp-chat-panel').find((each) => !each.closest('[data-kept-agent-parking]'))!);
  const write = (text: string) => {
    const box = panel().getByRole('textbox');
    expect(box.closest('[inert]'), 'the box takes no typing').toBeNull();
    fireEvent.change(box, { target: { value: text } });
    fireEvent.click(panel().getByTestId('acp-chat-send'));
  };
  const prompts = () => sentOf('session/prompt').map(({ params }) => (params as { prompt: Array<{ text: string }> }).prompt[0]?.text);
  const agentAnswers = async (session: string) => {
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
    replyTo('session/new', { sessionId: session });
  };

  it('waits in sight for the other conversation to end, and goes out then, once', async () => {
    const view = await bootAtRest();
    await startUserTurn('Run the checks.');
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    write('Which pages are stale?');
    await settled();
    expect(panel().getByTestId('acp-starting-held')).toHaveTextContent('Which pages are stale?');
    expect(panel().getByTestId('acp-turn-tail-now')).toHaveTextContent('sendWhenFree');
    expect(panel().getByRole('textbox')).toHaveValue('');
    expect(bridge.starts, 'a second agent in the folder').toBe(1);

    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    bridge.sent = [];
    await waitFor(() => expect(bridge.starts).toBe(2));
    await agentAnswers('s-2');
    await waitFor(() => expect(prompts()).toEqual(['Which pages are stale?']));
    await settled();
    expect(prompts()).toHaveLength(1);
  });

  it('comes back to the box for the person who takes it back', async () => {
    const view = await bootAtRest();
    bridge.leftRunning = true;
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    write('Which pages are stale?');
    fireEvent.click(await panel().findByTestId('acp-starting-take-back'));
    expect(panel().getByRole('textbox')).toHaveValue('Which pages are stale?');
    expect(panel().queryByTestId('acp-starting-held')).toBeNull();
  });

  /** A check of the map, which goes on without a screen while the chat beside it has an agent of its own. */
  const holdFolder = async () => {
    const key = 'map-question:/vault:claude-acp';
    act(() => {
      keptPanels.seat(key, { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', resumeLatest: false, sessionEnabled: false });
    });
    await settled();
    act(() => {
      keptPanels.busyReporter(key)(true, false, true, () => {});
      keptPanels.leave(key);
    });
    await settled();
    return () => act(() => keptPanels.busyReporter(key)(false));
  };

  it('waits too where the chat has an agent of its own, and starts none beside the other', async () => {
    await bootAtRest();
    const letGo = await holdFolder();
    expect(panel().getByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
    write('Which pages are stale?');
    await settled();
    expect(prompts(), 'sent beside the agent that works').toEqual(['Start the dev server.']);
    letGo();
    await waitFor(() => expect(prompts()).toEqual(['Start the dev server.', 'Which pages are stale?']));
    expect(bridge.starts, 'its own agent').toBe(1);
  });

  it('starts no agent for New chat until the folder is free', async () => {
    await bootAtRest();
    const letGo = await holdFolder();
    fireEvent.click(panel().getByTestId('acp-chat-new'));
    await settled();
    expect([ended(), bridge.starts], 'a second agent in the folder').toEqual([1, 1]);
    letGo();
    await waitFor(() => expect(bridge.starts).toBe(2));
  });
});

describe('the chat of an agent that left a command', () => {
  const line = () => screen.queryByTestId('acp-command-left');
  /** A second turn that ran a command, which goes on when `left`. */
  const runCommand = async (left: boolean | null) => {
    await bootAtRest();
    await startUserTurn('Start it.');
    ran('pnpm dev', 'execute');
    bridge.leftRunning = left;
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await settled();
  };

  it('says so with a Stop where the agent itself tells nothing, until it has ended', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await runCommand(true);
    await waitFor(() => expect(line()).toHaveTextContent('commandLeft'));
    bridge.leftRunning = false;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(line()).toBeNull();
  });

  it.each([false, null])('says nothing where the answer is %s', async (left) => {
    await runCommand(left);
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
    expect(line()).toBeNull();
  });
});

describe('a double click on Stop', () => {
  it('does not press New chat, which stands under the pointer once Stop has gone', async () => {
    await bootAtRest();
    fireEvent.click(screen.getByTestId('acp-chat-new'), { detail: 2 });
    await settled();
    expect([ended(), bridge.starts]).toEqual([0, 1]);
    fireEvent.click(screen.getByTestId('acp-chat-new'), { detail: 1 });
    await waitFor(() => expect([ended(), bridge.starts]).toEqual([1, 2]));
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

  it('asks again in the words of what is left once the answer it asked about has come', async () => {
    await bootAtRest();
    await startUserTurn('Run the checks.');
    await pressNewChat();
    expect(asked()).toHaveTextContent('working');
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await settled();
    expect(asked(), 'it says that a finished agent still works').not.toHaveTextContent('working');
    expect(asked()).toHaveTextContent('finished');
    expect(ended()).toBe(0);
    fireEvent.click(screen.getByText('leaveFinished'));
    await waitFor(() => expect(bridge.starts).toBe(2));
  });

  it('says that a command runs once the answer it asked about has come and left one', async () => {
    await bootAtRest();
    await startUserTurn('Start the dev server again.');
    await pressNewChat();
    bridge.leftRunning = true;
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await settled();
    expect(asked()).toHaveTextContent('running');
  });

  it('says that the agent finished once the command it asked about has ended', async () => {
    await bootAtRest();
    bridge.leftRunning = true;
    vi.useFakeTimers();
    await pressNewChat();
    expect(asked()).toHaveTextContent('running');
    bridge.leftRunning = false;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked()).toHaveTextContent('finished');
  });

  /** The list of past chats holds the open one, as every agent's list does. */
  const listPastChats = async () => {
    await waitFor(() => expect(sentOf('session/list').length).toBeGreaterThan(0));
    const call = sentOf('session/list').at(-1);
    emit({ jsonrpc: '2.0', id: call?.id, result: { sessions: [
      { sessionId: 's-1', cwd: '/vault', title: 'Start the dev server.', updatedAt: null },
      { sessionId: 's-old', cwd: '/vault', title: 'Yesterday', updatedAt: null },
    ] } });
    fireEvent.click(await screen.findByTestId('acp-chat-history'));
    return async (sessionId: string) => {
      const items = await screen.findAllByTestId('acp-chat-history-item');
      fireEvent.click(items.find((item) => item.dataset.sessionId === sessionId)!);
      await settled();
    };
  };

  it('only closes the list when the person picks the chat they are in', async () => {
    await bootAtRest();
    const pick = await listPastChats();
    bridge.leftRunning = true;
    await pick('s-1');
    expect(asked(), 'it asks to leave the chat for itself').toBeNull();
    expect([ended(), bridge.starts]).toEqual([0, 1]);
    expect(screen.getByTestId('acp-chat-history')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('Start the dev server.');
  });

  it('asks before it leaves for another past chat', async () => {
    await bootAtRest();
    const pick = await listPastChats();
    bridge.leftRunning = true;
    await pick('s-old');
    expect(asked()).toHaveTextContent('running');
    expect(ended()).toBe(0);
  });
});

describe('picking another tool in a conversation at rest', () => {
  function TwoTools() {
    const [tool, setTool] = useState('claude-acp');
    return (
      <ToastProvider>
        <AcpChatPanelKeeper />
        <AcpChatPanel
          key={tool}
          keepKey={`project:/vault:${tool}`}
          runtimeId={tool}
          runtimeLabel={tool}
          runtimes={[{ id: 'claude-acp', label: 'claude-acp' }, { id: 'codex-acp', label: 'codex-acp' }]}
          onRuntimeChange={setTool}
          vaultRoot="/vault"
          mcpServers={[{ name: 'atlas-vault' }]}
          resumeLatest={false}
        />
      </ToastProvider>
    );
  }
  const pickCodex = async () => {
    fireEvent.click(screen.getByTestId('acp-chat-runtime'));
    fireEvent.click(await screen.findByRole('option', { name: 'codex-acp' }));
    await settled();
  };

  it('asks before it ends a command that runs, and ends it once the person says so', async () => {
    await bootAtRest(<TwoTools />);
    bridge.leftRunning = true;
    await pickCodex();
    expect(ended(), 'picking a tool ended a running server').toBe(0);
    expect(screen.getByTestId('acp-leave-question')).toHaveTextContent('running');
    fireEvent.click(screen.getByText('leave'));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
    expect(toldEnded()).toBe(0);
  });

  it('switches at the press when nothing would end with it', async () => {
    await bootAtRest(<TwoTools />);
    await pickCodex();
    expect(screen.queryByTestId('acp-leave-question')).toBeNull();
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(ended()).toBe(1);
  });
});
