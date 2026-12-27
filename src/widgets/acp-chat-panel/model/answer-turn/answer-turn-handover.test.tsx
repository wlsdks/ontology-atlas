/**
 * One conversation for both screens: a turn Needs you starts with no dock on screen, and Review's
 * dock seating it. The panel, its keeper and the session are real; the agent and the document are not.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bridge, permissionRequest, emit, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import type { DocumentAnswers } from '@/features/question-answer';

const disk = vi.hoisted(() => ({ document: null as unknown }));
/** Makes the body of the panel that has the folder throw as it renders. */
const body = vi.hoisted(() => ({ crash: () => {} }));

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('../../ui/AcpChatPanelBody', async (original) => {
  const real = await original<typeof import('../../ui/AcpChatPanelBody')>();
  const AcpChatPanelBody: typeof real.AcpChatPanelBody = (props) => {
    const [broken, setBroken] = useState(false);
    const hasFolder = !props.folderBusy;
    useEffect(() => {
      if (hasFolder) body.crash = () => setBroken(true);
    }, [hasFolder]);
    if (broken) throw new Error('render crash');
    return <real.AcpChatPanelBody {...props} />;
  };
  return { ...real, AcpChatPanelBody };
});

vi.mock('./question-answer', async (original) => {
  const real = await original<typeof import('./question-answer')>();
  return { ...real, questionAnswer: { ...real.questionAnswer, read: async () => disk.document } };
});
vi.mock('../use-vault-agent-runtime', () => {
  const runtime = { id: 'claude-acp', label: 'Claude Code' };
  const answer = { route: 'agent', runtime, runtimes: [runtime], setRuntimeId: () => {}, mcpServers: [{ name: 'atlas-vault' }] };
  return { useVaultAgentRuntime: () => answer };
});
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<typeof import('@/entities/vault-session')>()),
  useVaultSessionIdentityScope: () => 'folder-a',
  useLocalVaultState: () => ({ handle: { name: 'vault' } }),
  useGrantedVaultFiles: () => null,
}));

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { workRuns } from '@/features/work-run';

import { AcpChatPanel } from '../../ui/AcpChatPanel';
import { AcpChatPanelKeeper } from '../../ui/AcpChatPanelKeeper';
import { folderBusyFor, folderBusyOf, heldProps, keptPanels, type KeptPanel } from '../kept-panels';
import { answerTurnKey } from './answer-turns';
import { answerTurns } from './answer-turn-store';
import { conversationRequests } from './conversation-request';
import { useUnverifiedConversation } from './use-unverified-conversation';

const ROOT = '/vault';
const ASKED = ['Who approves?', 'How long?'];
let conversation: ReturnType<typeof useUnverifiedConversation>;

/** Needs you: it sends through the conversation and shows no dock. */
function NeedsYou() {
  const held = useUnverifiedConversation(ROOT);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  conversation = held;
  return null;
}
/** Review: its dock seats the same conversation, its session off until the frame settles. */
function Review({ settled = true }: { settled?: boolean }) {
  const held = useUnverifiedConversation(ROOT);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  conversation = held;
  return <div data-testid="review"><AcpChatPanel {...held.dockProps} sessionEnabled={settled} /></div>;
}
const App = ({ children }: { children?: ReactNode }) => <StrictMode><AcpChatPanelKeeper />{children}</StrictMode>;

/** What a panel is told of the conversation it waits for. */
const folderBusyOn = (panel: KeptPanel) => heldProps(panel.key, panel.props).folderBusy;
const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt').map((message) => JSON.stringify(message.params));
const send = async (statement: string, from: 'forYou' | 'unverified' = 'forYou') => {
  let result = '';
  await act(async () => {
    result = await answerTurns.send({ conversation, slug: 'refund', statement, typed: `Answer to ${statement}`, locale: 'en', from });
  });
  return result;
};
const turnOf = (statement: string) => answerTurns.read().get(answerTurnKey(ROOT, 'refund', statement)) ?? null;
async function agentConnects(session = 's-1') {
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
  act(() => replyTo('initialize', { protocolVersion: 1 }));
  // It resumes the folder's latest conversation; here there is none.
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/list')).toBe(true));
  act(() => replyTo('session/list', { sessions: [] }));
  await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/new')).toBe(true));
  act(() => replyTo('session/new', { sessionId: session }));
}
const agentEnds = () => act(async () => replyTo('session/prompt', { stopReason: 'end_turn' }));

beforeEach(() => {
  disk.document = { questions: ASKED.map((statement, index) => ({ line: index + 1, statement })), passages: [] } satisfies DocumentAnswers;
});
afterEach(async () => {
  cleanup();
  answerTurns.reset();
  conversationRequests.reset();
  keptPanels.reset();
  workRuns.reset();
  await resetPanelHarness();
});

describe('the one conversation of Needs you and Unverified', () => {
  it('sends exactly two prompts: one with no dock, not again when Review seats it, one more from there', async () => {
    const view = render(<App><NeedsYou /></App>);
    expect(await send(ASKED[0]!)).toBe('sent');
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));

    view.rerender(<App><Review /></App>);
    expect(screen.getByTestId('review').querySelector('[data-testid="acp-chat-panel"]')).not.toBeNull();
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'notWritten' }));
    expect(prompts()).toHaveLength(1);

    expect(await send(ASKED[1]!)).toBe('sent');
    await waitFor(() => expect(prompts()).toHaveLength(2));
    expect(prompts()[1]).toContain('Answer to How long?');
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    expect(prompts()).toHaveLength(2);
    expect(bridge.starts).toBe(1);
  });

  it('is named by the screen the answer was sent from, also once Review seats it', async () => {
    const screenOf = () => folderBusyFor('map:chat', ROOT)?.screen;
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    expect(screenOf()).toBe('forYou');
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    view.rerender(<App><Review /></App>);
    expect(screenOf()).toBe('forYou');
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));

    await send(ASKED[1]!, 'unverified');
    await waitFor(() => expect(prompts()).toHaveLength(2));
    expect(screenOf()).toBe('changes');
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
  });

  it('keeps connecting when Review seats it unsettled and leaves again before the agent is ready', async () => {
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    view.rerender(<App><Review settled={false} /></App>);
    view.rerender(<App><NeedsYou /></App>);
    expect(turnOf(ASKED[0]!)?.phase).toBe('connecting');
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    expect(bridge.starts).toBe(1);
  });

  it('is not sent again by a conversation opened after the turn', async () => {
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
    act(() => keptPanels.reset());
    bridge.sent = [];
    view.rerender(<App><Review /></App>);
    await agentConnects('s-2');
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(prompts()).toHaveLength(0);
  });

  describe('asked to show an earlier answer, over a parked conversation', () => {
    const loads = () => bridge.sent.filter((message) => message.method === 'session/load').map((message) => (message.params as { sessionId: string }).sessionId);
    const composer = () => screen.getByTestId('acp-chat-composer').querySelector('textarea')!;
    /** The first answer ran in s-1; the second runs in s-2, begun from Review, whose dock was left with a line typed. */
    const parkSecond = async () => {
      const view = render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await agentConnects('s-1');
      await waitFor(() => expect(prompts()).toHaveLength(1));
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
      act(() => keptPanels.reset());
      bridge.sent = [];
      await send(ASKED[1]!);
      await agentConnects('s-2');
      await waitFor(() => expect(prompts()).toHaveLength(1));
      view.rerender(<App><Review /></App>);
      fireEvent.change(composer(), { target: { value: 'Half a thought' } });
      view.rerender(<App><NeedsYou /></App>);
      return view;
    };
    const showFirst = () => act(() => answerTurns.showConversation(turnOf(ASKED[0]!)!.key));

    it('moves the panel to it, and keeps what was typed there', async () => {
      const view = await parkSecond();
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
      expect(keptPanels.read()).toHaveLength(1);
      bridge.sent = [];
      showFirst();
      // Before the dock has settled, the other conversation is already off the screen.
      view.rerender(<App><Review settled={false} /></App>);
      expect(screen.getByTestId('acp-chat-panel')).not.toHaveTextContent(ASKED[1]!);
      view.rerender(<App><Review /></App>);
      await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
      act(() => replyTo('initialize', { protocolVersion: 1 }));
      await waitFor(() => expect(loads()).toEqual(['s-1']));
      act(() => replyTo('session/load', {}));
      await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
      expect(composer()).toHaveValue('Half a thought');
      expect(prompts()).toHaveLength(0);
    });

    /** Review is open and the panel is on its way to the first answer: its old agent has not ended yet. */
    const moveBegins = async () => {
      const view = await parkSecond();
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
      bridge.sent = [];
      let stopped = () => {};
      bridge.stopping = new Promise((resolve) => {
        stopped = resolve;
      });
      showFirst();
      view.rerender(<App><Review /></App>);
      const starts = bridge.starts;
      return { view, starts, stopped: () => act(async () => stopped()) };
    };
    const firstOpens = async () => {
      await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
      act(() => replyTo('initialize', { protocolVersion: 1 }));
      await waitFor(() => expect(loads()).toEqual(['s-1']));
      act(() => replyTo('session/load', {}));
    };

    it('holds a request sent during the move, and sends it there', async () => {
      const { stopped } = await moveBegins();
      fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
      expect(composer()).toHaveValue('');
      await stopped();
      await firstOpens();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      expect(prompts()[0]).toContain('Half a thought');
      expect(prompts()[0]).toContain('s-1');
      await agentEnds();
    });

    it('starts no agent for a dock left during the move', async () => {
      const { view, starts, stopped } = await moveBegins();
      view.rerender(<App><NeedsYou /></App>);
      expect(keptPanels.read()).toHaveLength(0);
      await stopped();
      expect(bridge.starts).toBe(starts);
    });

    it('finishes the move with no screen while an answer waits on it', async () => {
      const { view, starts, stopped } = await moveBegins();
      expect(await send(ASKED[1]!)).toBe('sent');
      view.rerender(<App><NeedsYou /></App>);
      expect(keptPanels.read()).toHaveLength(1);
      await stopped();
      expect(bridge.starts).toBe(starts + 1);
      await firstOpens();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    });

    it('never moves one whose turn still runs', async () => {
      const view = await parkSecond();
      showFirst();
      view.rerender(<App><Review /></App>);
      expect(bridge.stopped).toHaveLength(1);
      expect(loads()).toEqual([]);
      expect(turnOf(ASKED[1]!)?.phase).toBe('writing');
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    });
  });

  it('cancelled while it connects sends nothing and ends the agent', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
    act(() => answerTurns.cancel(answerTurnKey(ROOT, 'refund', ASKED[0]!)));
    await waitFor(() => expect(bridge.stopped).toHaveLength(1));
    expect(keptPanels.read()).toEqual([]);
    expect(prompts()).toHaveLength(0);
  });

  it('stops the real turn, and shows the request it waits on', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    act(() => emit(permissionRequest('/vault/refund.md')));
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'asking', waitKey: expect.any(String) }));
    act(() => answerTurns.stop(answerTurnKey(ROOT, 'refund', ASKED[0]!)));
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/cancel')).toBe(true));
    expect(turnOf(ASKED[0]!)?.phase).toBe('stopping');
    await act(async () => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
  });

  it('ends no command the map left running, and goes once that has ended', async () => {
    const map = (
      <AcpChatPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
    );
    const view = render(<App>{map}</App>);
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
    act(() => replyTo('initialize', { protocolVersion: 1 }));
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/new')).toBe(true));
    act(() => replyTo('session/new', { sessionId: 's-map' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    bridge.leftRunning = true;
    view.rerender(<App><NeedsYou /></App>);
    await waitFor(() => expect(folderBusyOf(keptPanels.read()[0] ?? null)?.work).toBe('running'));

    expect(await send(ASKED[0]!)).toBe('running');
    expect(bridge.stopped, 'the answer ended a running server').toHaveLength(0);
    expect(bridge.starts).toBe(1);

    act(() => folderBusyOf(keptPanels.read()[0]!)!.stop());
    await waitFor(() => expect(bridge.stopped).toHaveLength(1));
    expect(await send(ASKED[0]!)).toBe('sent');
    await waitFor(() => expect(bridge.starts).toBe(2));
  });

  it('makes a dock of another conversation wait while it connects, then lets it start', async () => {
    const map = (
      <AcpChatPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
    );
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    view.rerender(<App><NeedsYou />{map}</App>);
    await waitFor(() => expect(bridge.starts).toBe(1));
    const folderBusy = folderBusyOn(keptPanels.read().find((panel) => panel.key.startsWith('project:'))!);
    expect(turnOf(ASKED[0]!)?.phase).toBe('connecting');
    // The waiting dock's own Stop takes the request back.
    act(() => folderBusy!.stop());
    expect(turnOf(ASKED[0]!)).toBeNull();
    await waitFor(() => expect(bridge.starts).toBe(2));
  });

  it('starts again for the next answer after the parked agent was stopped for rest', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await agentConnects();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(11 * 60_000);
      });
      expect(bridge.stopped).toHaveLength(1);
      expect(await send(ASKED[1]!)).toBe('sent');
      await waitFor(() => expect(bridge.starts).toBe(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up after the second failure to connect, reads the document and lets the folder go', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    for (const attempt of [1, 2]) {
      const calls = () => bridge.sent.filter((message) => message.method === 'initialize');
      await waitFor(() => expect(calls()).toHaveLength(attempt));
      expect(turnOf(ASKED[0]!)?.phase).toBe('connecting');
      act(() => emit({ jsonrpc: '2.0', id: calls().at(-1)!.id, error: { code: -32000, message: 'not signed in' } }));
    }
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
    expect(keptPanels.read()).toEqual([]);
    expect(prompts()).toHaveLength(0);
  });

  it('answers a request from the parked place, and the turn goes on there', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    act(() => emit(permissionRequest('/somewhere/else.md', 71, 'read')));
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('asking'));
    const waitKey = turnOf(ASKED[0]!)!.waitKey!;
    await waitFor(() => expect(chatWaits.read().get(waitKey)?.answer).toEqual({ kind: 'outsideAccess', path: '/somewhere/else.md' }));
    act(() => expect(chatWaits.respond(waitKey, 'allow_once')).toBe('sent'));
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('writing'));
    expect(keptPanels.read()).toHaveLength(1);
    expect(bridge.sent.some((message) => message.method === 'session/cancel')).toBe(false);
  });

  it('no longer carries the request once its turn runs, so a rebuilt panel cannot send it again', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    expect(keptPanels.read()[0]!.props.openingRequest?.text).toContain('Answer to Who approves?');
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await waitFor(() => expect(keptPanels.read()[0]!.props.openingRequest).toBeNull());
  });

  it('is taken back when every conversation is let go while it connects', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    act(() => keptPanels.reset());
    expect(turnOf(ASKED[0]!)).toBeNull();
    expect(conversationRequests.read(ROOT)).toBeNull();
  });

  describe('when its panel throws', () => {
    const map = (
      <AcpChatPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
    );
    const runPhases = () => [...workRuns.read().runs.values()].map(({ run }) => run.phase);
    const crash = () => act(async () => body.crash());
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('mid-turn, fails the answer, reads its document and lets the waiting dock start', async () => {
      const view = render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await agentConnects();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      view.rerender(<App><NeedsYou />{map}</App>);
      await waitFor(() => expect(keptPanels.read().map((panel) => Boolean(folderBusyOn(panel)))).toEqual([false, true]));

      await crash();
      await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
      expect(runPhases()).toEqual(['ended']);
      expect(bridge.stopped).toHaveLength(1);
      expect(keptPanels.read().map((panel) => panel.key)).toEqual(['project:/vault:claude-acp']);
      await waitFor(() => expect(bridge.starts).toBe(2));
    });

    it('while the agent connects, fails the answer at once and sends nothing', async () => {
      render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
      await crash();
      await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
      expect(runPhases()).toEqual(['ended']);
      expect(keptPanels.read()).toEqual([]);
      expect(conversationRequests.read(ROOT)).toBeNull();
      expect(prompts()).toHaveLength(0);
      // The next answer starts a panel of its own.
      expect(await send(ASKED[1]!)).toBe('sent');
      await waitFor(() => expect(bridge.starts).toBe(2));
    });

    it('in a dock on screen, holds the folder no longer and keeps the failure with its Retry there', async () => {
      render(<App><Review /></App>);
      await send(ASKED[0]!);
      await agentConnects();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      await crash();
      await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
      expect(keptPanels.read()).toMatchObject([{ seated: true, busy: false, stop: null, withdraw: null }]);
      expect(screen.getByTestId('review').querySelector('button')).not.toBeNull();
    });
  });

  it('is not ended while it writes by a dock of another conversation, which waits', async () => {
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    view.rerender(
      <App>
        <NeedsYou />
        <AcpChatPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
      </App>,
    );
    await waitFor(() => expect(keptPanels.read().map((panel) => Boolean(folderBusyOn(panel)))).toEqual([false, true]));
    expect(turnOf(ASKED[0]!)?.phase).toBe('writing');
    expect(bridge.stopped).toHaveLength(0);
    expect(bridge.starts).toBe(1);
  });
});
