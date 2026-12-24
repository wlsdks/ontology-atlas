/**
 * An agent that left a command in the background goes on by itself when it ends: it reports, with no
 * prompt from Atlas. The lines are the recorded ones of `tests/fixtures/acp-agent-own-turn.ts`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  COMMAND_ENDS,
  ENDS_INSIDE_THE_ANSWER,
  LEAVES_A_COMMAND,
  REPORT_OVER,
  REPORT_STOPPED,
  REPORTS,
  REPORTS_AT_ONCE,
  type RecordedLine,
} from '@/tests/fixtures/acp-agent-own-turn';
import {
  answerFor,
  bridge,
  emit,
  mcpPermissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';

import { ToastProvider } from '@/shared/ui';

import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});

const PROJECT = 'project:/vault:claude-acp';
const LIBRARY = 'library:/vault:claude-acp';

function App({ seat }: { seat: string | null }) {
  return (
    <ToastProvider>
      <AcpChatPanelKeeper />
      {seat ? (
        <AcpChatPanel
          key={seat}
          keepKey={seat}
          runtimeId="claude-acp"
          runtimeLabel="Claude Code"
          vaultRoot="/vault"
          mcpServers={[{ name: 'atlas-vault' }]}
          resumeLatest={false}
          suggestions={[{ kind: 'check', params: { count: 8 } }]}
        />
      ) : null}
    </ToastProvider>
  );
}

const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);
const settled = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); });
const play = async (lines: readonly RecordedLine[]) => {
  act(() => {
    for (const { line } of lines) {
      if ('answers' in line) replyTo('session/prompt', { stopReason: line.answers });
      else emit(line);
    }
  });
  await settled();
};
const status = () => screen.getByTestId('acp-chat-panel').dataset.acpStatus;
const ended = () => bridge.stopped.length;
/** The app's own look at what runs, which it repeats every few seconds. */
const lookAgain = () => act(() => vi.advanceTimersByTimeAsync(10_000));

/** A conversation whose agent left a command and rests. */
async function bootWithACommandLeft() {
  const view = render(<App seat={PROJECT} />);
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
  replyTo('session/new', { sessionId: 's-1' });
  await waitFor(() => expect(status()).toBe('ready'));
  await startUserTurn('Run the tests and report.');
  bridge.leftRunning = true;
  await play(LEAVES_A_COMMAND);
  expect(status()).toBe('ready');
  return view;
}

/** The process is gone, so a look at the computer finds nothing of this agent any more. */
const commandEnds = async () => {
  bridge.leftRunning = false;
  await play(COMMAND_ENDS);
};

afterEach(async () => {
  vi.useRealTimers();
  await resetPanelHarness();
  // After the panels are gone: one that goes may say what ended with it.
  toast.dismiss();
});

describe('an agent that goes on by itself once its command has ended', () => {
  it('is at work from the end of the command, before its first word, until it rests', async () => {
    await bootWithACommandLeft();
    await commandEnds();
    expect(status(), 'the chat says it is ready while the agent works').toBe('thinking');
    await play(REPORTS);
    expect(status()).toBe('thinking');
    await play(REPORT_OVER);
    expect(status()).toBe('ready');
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('All of them pass.');
  });

  it('is not ended by a chat that waits on another screen, which starts once the report is written', async () => {
    const view = await bootWithACommandLeft();
    vi.useFakeTimers();
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    await commandEnds();
    await lookAgain();
    expect(ended(), 'the agent ended before its first word').toBe(0);
    expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
    await play(REPORTS);
    await lookAgain();
    expect(ended(), 'the agent ended in the middle of its report').toBe(0);
    await play(REPORT_OVER);
    await lookAgain();
    expect([ended(), bridge.starts]).toEqual([1, 2]);
  });

  it('is not ended by a chat opened on another screen while it reports', async () => {
    const view = await bootWithACommandLeft();
    await commandEnds();
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    expect([ended(), bridge.starts]).toEqual([0, 1]);
    expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
  });

  it('is not ended because its screen is left', async () => {
    const view = await bootWithACommandLeft();
    await commandEnds();
    view.rerender(<App seat={null} />);
    await settled();
    await play([...REPORTS, ...REPORT_OVER]);
    view.rerender(<App seat={PROJECT} />);
    await settled();
    expect([ended(), bridge.starts], 'the same agent').toEqual([0, 1]);
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('All of them pass.');
  });

  it('is asked about by New chat', async () => {
    await bootWithACommandLeft();
    await commandEnds();
    fireEvent.click(screen.getByTestId('acp-chat-new'));
    await settled();
    expect(ended(), 'New chat ended the report').toBe(0);
    expect(screen.getByTestId('acp-leave-question')).toHaveTextContent('working');
  });

  it('is stopped by Stop', async () => {
    await bootWithACommandLeft();
    await commandEnds();
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await settled();
    expect(sentOf('session/cancel')).toHaveLength(1);
    await play(REPORT_STOPPED);
    expect(status()).toBe('ready');
    expect(ended(), 'Stop ends the report, not the agent').toBe(0);
  });

  it('asks the person for a write in its report, as in any turn', async () => {
    await bootWithACommandLeft();
    await commandEnds();
    emit(mcpPermissionRequest('mcp__atlas-vault__add_concept', 78, { slug: 'capabilities/tests' }));
    await waitFor(() => expect(screen.queryByTestId('acp-permission-card') ?? answerFor(78)).toBeTruthy());
    expect(answerFor(78), 'the write was refused unasked').toBeUndefined();
    expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument();
  });

  it('is at work in the instant between the end of the process and what the agent says of it', async () => {
    const view = await bootWithACommandLeft();
    bridge.leftRunning = false;
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    expect(ended(), 'the report was lost to a look at the wrong moment').toBe(0);
    await play([...COMMAND_ENDS, ...REPORTS]);
    expect(ended()).toBe(0);
  });
});

describe('a command the agent waits for, named by the call that started it', () => {
  const COMMAND = 'pnpm test --watch=false';
  const line = () => screen.queryByTestId('acp-command-left');

  it('stands beside a Stop in its own chat at rest, which ends it and keeps the conversation', async () => {
    await bootWithACommandLeft();
    await waitFor(() => expect(line()).toHaveTextContent(COMMAND));
    bridge.sent = [];
    fireEvent.click(screen.getByTestId('acp-command-left-stop'));
    await waitFor(() => expect([ended(), bridge.starts]).toEqual([1, 2]));
    expect(line()).toBeNull();
    expect(screen.getByTestId('acp-chat-panel')).toHaveTextContent('I will report when they end.');
    expect(screen.getByTestId('acp-starting')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-starting-suggestions'), 'first requests are for a conversation without any').toBeNull();
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
    replyTo('initialize', { protocolVersion: 1, agentCapabilities: { loadSession: true } });
    await waitFor(() => expect(sentOf('session/load')).toMatchObject([{ params: { sessionId: 's-1' } }]));
    expect(screen.queryByText('leaving.ended'), 'the person ended it themselves').toBeNull();
  });

  it('is gone from there once it has ended and the agent goes on', async () => {
    await bootWithACommandLeft();
    await waitFor(() => expect(line()).toBeInTheDocument());
    await commandEnds();
    expect(line()).toBeNull();
  });

  it('is named on the card of a chat that waits for it, and in the question of New chat', async () => {
    const view = await bootWithACommandLeft();
    fireEvent.click(screen.getByTestId('acp-chat-new'));
    expect(await screen.findByTestId('acp-leave-question')).toHaveTextContent(COMMAND);
    fireEvent.click(screen.getByText('stay'));
    view.rerender(<App seat={LIBRARY} />);
    await waitFor(() => expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent(COMMAND));
  });
});

describe('a command that ends while the answer is written', () => {
  it('keeps the turn open until the agent rests, for it goes straight on', async () => {
    const view = render(<App seat={PROJECT} />);
    await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(status()).toBe('ready'));
    await startUserTurn('Run the tests and report.');
    await play(ENDS_INSIDE_THE_ANSWER);
    expect(status(), 'the prompt is answered, the agent is not done').toBe('thinking');
    view.rerender(<App seat={LIBRARY} />);
    await settled();
    expect(ended()).toBe(0);
    await play(REPORTS_AT_ONCE);
    await waitFor(() => expect([ended(), bridge.starts]).toEqual([1, 2]));
  });
});
