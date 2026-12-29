/**
 * One conversation for both screens: a turn Needs you starts with no dock on screen, and Review's
 * dock seating it. The panel, its keeper and the session over the talk are real; Claude Code and the document are not.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import type { DocumentAnswers } from '@/features/question-answer';

const disk = vi.hoisted(() => ({ document: null as unknown }));
/** Makes the body of the panel that has the folder throw as it renders. */
const body = vi.hoisted(() => ({ crash: () => {} }));

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('../../ui/AgentTalkPanelBody', async (original) => {
  const real = await original<typeof import('../../ui/AgentTalkPanelBody')>();
  const AgentTalkPanelBody: typeof real.AgentTalkPanelBody = (props) => {
    const [broken, setBroken] = useState(false);
    const hasFolder = !props.folderBusy;
    useEffect(() => {
      if (hasFolder) body.crash = () => setBroken(true);
    }, [hasFolder]);
    if (broken) throw new Error('render crash');
    return <real.AgentTalkPanelBody {...props} />;
  };
  return { ...real, AgentTalkPanelBody };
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

import { AgentTalkPanel } from '../../ui/AgentTalkPanel';
import { AgentTalkPanelKeeper } from '../../ui/AgentTalkPanelKeeper';
import { folderBusyFor, folderBusyOf, heldProps, keptHolder, keptPanels, type KeptPanel } from '../kept-panels';
import { answerTurnKey } from './answer-turns';
import { answerTurns } from './answer-turn-store';
import { conversationRequests } from './conversation-request';
import { useLeftCommand } from './folder-agents';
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
  return <div data-testid="review"><AgentTalkPanel {...held.dockProps} sessionEnabled={settled} /></div>;
}
const App = ({ children }: { children?: ReactNode }) => <StrictMode><AgentTalkPanelKeeper />{children}</StrictMode>;

/** What a panel is told of the conversation it waits for. */
const folderBusyOn = (panel: KeptPanel) => heldProps(panel.key, panel.props).folderBusy;
let claude: ReturnType<typeof newClaude>;
const prompts = () => claude.asked;
/** The terminals that were ended. */
const ended = () => claude.talk.did.ended;
const send = async (statement: string, from: 'forYou' | 'unverified' = 'forYou') => {
  let result = '';
  await act(async () => {
    result = await answerTurns.send({ conversation, slug: 'refund', statement, typed: `Answer to ${statement}`, locale: 'en', from });
  });
  return result;
};
const turnOf = (statement: string) => answerTurns.read().get(answerTurnKey(ROOT, 'refund', statement)) ?? null;
const agentConnects = () => act(async () => claude.isReady());
const agentEnds = () => inTalk(() => claude.finish());

beforeEach(() => {
  claude = newClaude();
  claude.holdStarts();
  disk.document = { questions: ASKED.map((statement, index) => ({ line: index + 1, statement })), passages: [] } satisfies DocumentAnswers;
});
afterEach(async () => {
  cleanup();
  answerTurns.reset();
  conversationRequests.reset();
  workRuns.reset();
  await resetPanel();
});

describe('the one conversation of Needs you and Unverified', () => {
  it('sends exactly two prompts: one with no dock, not again when Review seats it, one more from there', async () => {
    const view = render(<App><NeedsYou /></App>);
    expect(await send(ASKED[0]!)).toBe('sent');
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));

    view.rerender(<App><Review /></App>);
    expect(screen.getByTestId('review').querySelector('[data-testid="agent-talk-panel"]')).not.toBeNull();
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'notWritten' }));
    expect(prompts()).toHaveLength(1);

    expect(await send(ASKED[1]!)).toBe('sent');
    await waitFor(() => expect(prompts()).toHaveLength(2));
    expect(prompts()[1]).toContain('Answer to How long?');
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    expect(prompts()).toHaveLength(2);
    expect(claude.asksToOpen).toBe(1);
  });

  it('waits for the person while the agent asks in its terminal before it begins, and tells every screen of it', async () => {
    claude = newClaude({ asksToTrust: true });
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await inTalk(() => claude.talk.tell({ kind: 'asks-first', asks: 'trusts-the-folder' }));
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('asking'));
    const wait = chatWaits.read().get(turnOf(ASKED[0]!)?.waitKey ?? '');
    expect(wait?.ask?.target, 'its row leads to the question').toContain('talk.away.trusts');
    expect(wait?.answer, 'no other screen can press Yes for the person').toEqual({ kind: 'openThere' });

    await inTalk(() => { claude.talk.tell({ kind: 'asks-first', asks: null }); claude.trusted(); });
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('writing'));
    expect(chatWaits.read().size).toBe(0);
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
    expect(claude.asksToOpen).toBe(1);
  });

  it('is not sent again by a conversation opened after the turn', async () => {
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await agentEnds();
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
    act(() => keptPanels.reset());
    view.rerender(<App><Review /></App>);
    await agentConnects();
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    expect(prompts()).toHaveLength(1);
  });

  describe('asked to show an earlier answer, over a parked conversation', () => {
    const composer = () => screen.getByTestId('talk-composer').querySelector('textarea')!;
    const shown = () => claude.talk.did.shown;
    /** Two answers ran, each in a conversation of its own; the dock of the second was left with a line typed. */
    const parkSecond = async () => {
      const view = render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await agentConnects();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      const first = claude.talk.did.opened[0]!.id;
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
      act(() => keptPanels.reset());
      claude.wire.list = async () => ({ talks: [], isWhole: true });
      await send(ASKED[1]!);
      await waitFor(() => expect(prompts()).toHaveLength(2));
      claude.wire.list = claude.talk.wire.list;
      view.rerender(<App><Review /></App>);
      fireEvent.change(composer(), { target: { value: 'Half a thought' } });
      view.rerender(<App><NeedsYou /></App>);
      return { view, first };
    };
    const showFirst = () => act(() => answerTurns.showConversation(turnOf(ASKED[0]!)!.key));

    /** Review is open and the panel is on its way to the first answer: its old terminal has not ended yet. */
    const moveBegins = async () => {
      const { view, first } = await parkSecond();
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
      let end = () => {};
      const ends = claude.wire.end;
      claude.wire.end = async (terminal) => { await new Promise<void>((resolve) => { end = resolve; }); await ends(terminal); };
      showFirst();
      view.rerender(<App><Review settled={false} /></App>);
      expect(screen.getByTestId('agent-talk-panel'), 'the other conversation is still on screen').not.toHaveTextContent(ASKED[1]!);
      view.rerender(<App><Review /></App>);
      return { view, first, stopped: () => act(async () => { claude.wire.end = ends; end(); }) };
    };

    it('moves the panel to it, and keeps what was typed there', async () => {
      const { first, stopped } = await moveBegins();
      await stopped();
      await waitFor(() => expect(shown()).toEqual([first]));
      await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
      expect(composer()).toHaveValue('Half a thought');
      expect(prompts()).toHaveLength(2);
    });

    it('holds a request sent during the move, and sends it there', async () => {
      const { first, stopped } = await moveBegins();
      fireEvent.keyDown(composer(), { key: 'Enter', code: 'Enter' });
      expect(composer()).toHaveValue('');
      await stopped();
      await waitFor(() => expect(prompts()).toHaveLength(3));
      expect(prompts()[2]).toBe('Half a thought');
      expect(claude.talk.did.opened.at(-1)?.conversation).toMatchObject({ kind: 'goes-on', opened: first });
      await agentEnds();
    });

    it('shows no conversation for a dock left during the move', async () => {
      const { view, stopped } = await moveBegins();
      view.rerender(<App><NeedsYou /></App>);
      expect(keptPanels.read()).toHaveLength(0);
      await stopped();
      expect([shown(), claude.asksToOpen]).toEqual([[], 2]);
    });

    it('finishes the move with no screen while an answer waits on it', async () => {
      const { view, first, stopped } = await moveBegins();
      expect(await send(ASKED[1]!)).toBe('sent');
      view.rerender(<App><NeedsYou /></App>);
      expect(keptPanels.read()).toHaveLength(1);
      await stopped();
      await waitFor(() => expect(prompts()).toHaveLength(3));
      expect(shown()).toEqual([first]);
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    });

    it('never moves one whose turn still runs', async () => {
      const { view } = await parkSecond();
      const before = ended().length;
      showFirst();
      view.rerender(<App><Review /></App>);
      expect([ended().length, shown()]).toEqual([before, []]);
      expect(turnOf(ASKED[1]!)?.phase).toBe('writing');
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[1]!)?.phase).toBe('settled'));
    });
  });

  it('cancelled while it starts sends nothing and lets the folder go', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    act(() => answerTurns.cancel(answerTurnKey(ROOT, 'refund', ASKED[0]!)));
    await waitFor(() => expect(keptPanels.read()).toEqual([]));
    await agentConnects();
    expect(prompts()).toHaveLength(0);
  });

  it('stops the real turn, and shows the request it waits on', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await inTalk(() => claude.talk.ask('a', { kind: 'write', file: 'refund.md', text: 'x', others: [] }));
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'asking', waitKey: expect.any(String) }));
    claude.wire.stop = claude.talk.wire.stop;
    act(() => answerTurns.stop(answerTurnKey(ROOT, 'refund', ASKED[0]!)));
    await waitFor(() => expect(claude.talk.did.stopped).toHaveLength(1));
    expect(turnOf(ASKED[0]!)?.phase).toBe('stopping');
    await inTalk(() => claude.finish({ kind: 'stopped' }));
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
  });

  it('ends no command that the map may have left running, and goes once the person ended it', async () => {
    const map = (
      <AgentTalkPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
    );
    const view = render(<App>{map}</App>);
    await agentConnects();
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Start the server.' } });
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(prompts()).toHaveLength(1));
    claude.talk.next.leftRunning = { kind: 'not-known' };
    await agentEnds();
    view.rerender(<App><NeedsYou /></App>);
    await waitFor(() => expect(folderBusyOf(keptPanels.read()[0] ?? null)?.work).toBe('perhaps'));

    expect(await send(ASKED[0]!)).toBe('perhaps');
    expect(ended(), 'the answer ended what may run').toHaveLength(0);

    act(() => folderBusyOf(keptPanels.read()[0]!)!.stop());
    await waitFor(() => expect(ended()).toHaveLength(1));
    await waitFor(() => expect(keptPanels.read()).toEqual([]));
    expect(await send(ASKED[0]!)).toBe('sent');
    await waitFor(() => expect(prompts()).toHaveLength(2));
  });

  describe('beside a panel on show', () => {
    const PANEL = 'project:/vault:claude-acp';
    /** Needs you with words in the field. */
    function Writing() {
      useLeftCommand(ROOT, useUnverifiedConversation(ROOT).dockProps.keepKey, true);
      return <NeedsYou />;
    }
    const beside = () => screen.getByTestId('beside');
    const ask = async (text: string, nth: number) => {
      fireEvent.change(beside().querySelector('textarea')!, { target: { value: text } });
      fireEvent.click(screen.getByTestId('talk-send'));
      await waitFor(() => expect(prompts()).toHaveLength(nth));
    };
    const open = async () => {
      render(
        <App>
          <Writing />
          <div data-testid="beside"><AgentTalkPanel keepKey={PANEL} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest /></div>
        </App>,
      );
      await agentConnects();
      await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
      await ask('What is a launch?', 1);
    };

    it('writes the answer in a conversation of its own, and the panel goes on in the one it shows', async () => {
      await open();
      await agentEnds();
      const shown = claude.talk.did.opened[0]!.id;
      expect(await send(ASKED[0]!)).toBe('sent');
      await waitFor(() => expect(prompts()).toHaveLength(2));
      expect(claude.talk.did.opened).toHaveLength(2);
      expect(claude.talk.did.opened[1]!.id).not.toBe(shown);
      expect(claude.talk.did.opened[1]!.conversation).not.toMatchObject({ opened: shown });
      expect(ended(), 'the agent of the panel stays').toHaveLength(0);
      expect(beside()).toHaveTextContent('What is a launch?');
      expect(beside()).not.toHaveTextContent('Who approves?');
      await agentEnds();
      await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('settled'));
    });

    it('is held for a command the panel’s agent left, and goes once the person ended that', async () => {
      await open();
      claude.talk.next.leftRunning = { kind: 'commands', names: ['pnpm dev'] };
      await agentEnds();
      await waitFor(async () => expect(await send(ASKED[0]!)).toBe('running'));
      expect(prompts()).toHaveLength(1);
      const panel = () => keptPanels.read().find(({ key }) => key === PANEL)!;
      expect(folderBusyOf(panel())).toMatchObject({ commands: ['pnpm dev'] });
      claude.talk.next.leftRunning = { kind: 'nothing' };
      act(() => folderBusyOf(panel())!.stop());
      await waitFor(() => expect(ended()).toHaveLength(1));
      expect(beside()).toHaveTextContent('What is a launch?');
      expect(await send(ASKED[0]!)).toBe('sent');
      await waitFor(() => expect(prompts()).toHaveLength(2));
    });
  });

  it('makes a dock of another conversation wait while it connects, then lets it start', async () => {
    const map = (
      <AgentTalkPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
    );
    const view = render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    view.rerender(<App><NeedsYou />{map}</App>);
    const folderBusy = folderBusyOn(keptPanels.read().find((panel) => panel.key.startsWith('project:'))!);
    expect(turnOf(ASKED[0]!)?.phase).toBe('connecting');
    // The waiting dock's own Stop takes the request back.
    act(() => folderBusy!.stop());
    expect(turnOf(ASKED[0]!)).toBeNull();
    await waitFor(() => expect(keptPanels.read().map((panel) => panel.key)).toEqual(['project:/vault:claude-acp']));
    await agentConnects();
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
    expect(prompts()).toHaveLength(0);
  });

  it('starts again for the next answer after the parked terminal was ended for rest', async () => {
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
      expect(ended()).toHaveLength(1);
      expect(await send(ASKED[1]!)).toBe('sent');
      await waitFor(() => expect(claude.asksToOpen).toBe(2));
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives up where no terminal opens, reads the document and lets the folder go', async () => {
    claude.hold(async () => false);
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
    expect(keptHolder('project:/vault:claude-acp', ROOT)).toBeNull();
    expect(prompts()).toHaveLength(0);
  });

  it('answers a request from the parked place, and the turn goes on there', async () => {
    render(<App><NeedsYou /></App>);
    await send(ASKED[0]!);
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
    await inTalk(() => claude.talk.ask('a', { kind: 'tool', name: 'Read', fields: [{ name: 'file_path', value: '/somewhere/else.md' }] }));
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('asking'));
    const waitKey = turnOf(ASKED[0]!)!.waitKey!;
    await waitFor(() => expect(chatWaits.read().get(waitKey)?.answer).toEqual({ kind: 'outsideAccess', path: '/somewhere/else.md' }));
    act(() => expect(chatWaits.respond(waitKey, 'allow_once')).toBe('sent'));
    await waitFor(() => expect(turnOf(ASKED[0]!)?.phase).toBe('writing'));
    expect(keptPanels.read()).toHaveLength(1);
    expect([claude.talk.answersTo('a'), claude.talk.did.stopped]).toEqual([['allow-once'], []]);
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
      <AgentTalkPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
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
      await waitFor(() => expect(ended()).toHaveLength(1));
      expect(keptPanels.read().map((panel) => panel.key)).toEqual(['project:/vault:claude-acp']);
      await waitFor(() => expect(claude.starts).toBeGreaterThan(1));
    });

    it('while the agent connects, fails the answer at once and sends nothing', async () => {
      render(<App><NeedsYou /></App>);
      await send(ASKED[0]!);
      await waitFor(() => expect(claude.starts).toBeGreaterThan(0));
      await crash();
      await waitFor(() => expect(turnOf(ASKED[0]!)).toMatchObject({ phase: 'settled', outcome: 'unchanged' }));
      expect(runPhases()).toEqual(['ended']);
      expect(keptPanels.read()).toEqual([]);
      expect(conversationRequests.read(ROOT)).toBeNull();
      expect(prompts()).toHaveLength(0);
      // The next answer starts a panel of its own.
      expect(await send(ASKED[1]!)).toBe('sent');
      await agentConnects();
      await waitFor(() => expect(prompts()).toHaveLength(1));
      expect(prompts()[0]).toContain('How long?');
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
        <AgentTalkPanel keepKey="project:/vault:claude-acp" runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot={ROOT} resumeLatest={false} />
      </App>,
    );
    await waitFor(() => expect(keptPanels.read().map((panel) => Boolean(folderBusyOn(panel)))).toEqual([false, true]));
    expect(turnOf(ASKED[0]!)?.phase).toBe('writing');
    expect(ended()).toHaveLength(0);
    expect(claude.asksToOpen).toBe(1);
  });
});
