/**
 * Review docks the conversation Needs you also sends through. The page, its dock, the panel, its
 * keeper and the session over the talk are real; Claude Code and the folder's documents are not.
 */
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

const disk = vi.hoisted(() => ({ rows: [] as unknown[] }));
/** Makes the body of the panel on screen throw as it renders. */
const body = vi.hoisted(() => ({ crash: () => {} }));
vi.mock('@/widgets/agent-talk-panel/ui/AgentTalkPanelBody', async (original) => {
  const real = await original<typeof import('@/widgets/agent-talk-panel/ui/AgentTalkPanelBody')>();
  const AgentTalkPanelBody: typeof real.AgentTalkPanelBody = (props) => {
    const [broken, setBroken] = useState(false);
    useEffect(() => {
      body.crash = () => setBroken(true);
    }, []);
    if (broken) throw new Error('render crash');
    return <real.AgentTalkPanelBody {...props} />;
  };
  return { ...real, AgentTalkPanelBody };
});
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-document-answers', () => ({
  readDocumentAnswers: async (_root: string, slug: string) => ({
    questions: (disk.rows as RecordedUnknown[]).filter((row) => row.slug === slug).map(({ line, statement }) => ({ line, statement })),
    passages: [],
  }),
}));
vi.mock('@/widgets/agent-talk-panel/model/use-vault-agent-runtime', () => {
  const runtime = { id: 'claude-acp', label: 'Claude Code' };
  const answer = { route: 'agent', runtime, runtimes: [runtime], setRuntimeId: () => {}, mcpServers: [{ name: 'atlas-vault' }] };
  return { useVaultAgentRuntime: () => answer };
});

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { workRuns } from '@/features/work-run';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AgentTalkPanelKeeper, answerTurnKey, answerTurns, useUnverifiedConversation } from '@/widgets/agent-talk-panel';
import { conversationRequests } from '@/widgets/agent-talk-panel/model/answer-turn/conversation-request';

import { UnknownsPage } from './UnknownsPage';

// jsdom lays nothing out; the list's scroll to its selected row only needs to exist.
Element.prototype.scrollIntoView = function scrollIntoView() {};

const ROOT = '/vault';
const ASKED = 'Who approves a refund?';
const REVIEWED = 'Who owns the currency table?';
const UNREAD = 'How a refund is rounded.';
const KEY = answerTurnKey(ROOT, 'capabilities/refund', ASKED);
const row = (slug: string, line: number, statement: string, state: RecordedUnknown['state']): RecordedUnknown => ({ slug, line, statement, state, paths: [] });

type Shown = 'needsYou' | 'review' | 'elsewhere';
const vaultAt = (root: string) => ({
  status: 'loaded', handle: createTauriVaultHandle(root), example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
}) as const;
let stage: { shown: Shown; vault: ReturnType<typeof vaultAt> };
const redraws = new Set<() => void>();
const show = (next: Partial<typeof stage>) => act(async () => {
  stage = { ...stage, ...next };
  redraws.forEach((redraw) => redraw());
});

let conversation: ReturnType<typeof useUnverifiedConversation>;
function NeedsYou() {
  const held = useUnverifiedConversation(ROOT);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  conversation = held;
  return null;
}
function App() {
  const { shown, vault } = useSyncExternalStore((redraw) => {
    redraws.add(redraw);
    return () => redraws.delete(redraw);
  }, () => stage);
  return (
    <ToastProvider notificationsLabel="Notifications">
      <TooltipProvider>
        <FixedLocalVault vault={vault}>
          <AgentTalkPanelKeeper />
          {shown === 'needsYou' ? <NeedsYou /> : null}
          {shown === 'review' ? <UnknownsPage frame={{ title: 'Review', tabs: null, hidden: false }} /> : null}
        </FixedLocalVault>
      </TooltipProvider>
    </ToastProvider>
  );
}
async function open(shown: Shown) {
  stage = { shown, vault: vaultAt(ROOT) };
  await renderInAppRouter(<App />, { address: '/en/changes/' });
}

let claude: ReturnType<typeof newClaude>;
const prompts = () => claude.asked;
const turn = () => answerTurns.read().get(KEY) ?? null;
const sendFromNeedsYou = () => act(async () => {
  expect(await answerTurns.send({
    conversation, slug: 'capabilities/refund', statement: ASKED, typed: 'The finance lead.', locale: 'en', from: 'forYou',
  })).toBe('sent');
});
const agentConnects = () => act(async () => claude.isReady());
const agentEnds = () => inTalk(() => claude.finish());
const settle = async () => {
  await waitFor(() => expect(screen.getByTestId('unknowns-settle')).toBeEnabled());
  fireEvent.click(screen.getByTestId('unknowns-settle'));
};
const pick = async (statement: string) => {
  const found = await screen.findAllByText(statement);
  fireEvent.click(found.map((node) => node.closest('[role="option"], button')).find(Boolean) as HTMLElement);
};
const answerOnReview = async (typed: string) => {
  await pick(REVIEWED);
  fireEvent.change(screen.getByTestId('answer-field'), { target: { value: typed } });
  await waitFor(() => expect(screen.getByTestId('unknowns-record-answer')).toBeEnabled());
  fireEvent.click(screen.getByTestId('unknowns-record-answer'));
};
const openDoor = () => act(async () => {
  const entry = [...workRuns.read().runs.values()].filter((run) => run.kind === 'turn').at(-1);
  workRuns.openTurnDoor({ turnId: entry!.run.id } as Parameters<typeof workRuns.openTurnDoor>[0]);
});
const toasts = () => [...document.querySelectorAll('[data-sonner-toast] [data-content]')].map((toast) => toast.textContent);
const dockedPanel = () => screen.getByTestId('unknowns-agent-dock').querySelector('[data-testid="agent-talk-panel"]');

beforeEach(() => {
  claude = newClaude();
  claude.holdStarts();
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async (command: string) => (command === 'recorded_unknowns' ? { rows: disk.rows, documentsRead: 2, documentsUnreadable: 0 } : null) });
  disk.rows = [
    row('capabilities/refund', 9, ASKED, 'question'),
    row('capabilities/checkout', 4, REVIEWED, 'question'),
    row('capabilities/rounding', 7, UNREAD, 'unread'),
  ];
});
afterEach(async () => {
  cleanup();
  toast.dismiss();
  answerTurns.reset();
  conversationRequests.reset();
  chatWaits.reset();
  workRuns.reset();
  await resetPanel();
  vi.unstubAllGlobals();
});

it('carries a Needs you turn from connecting to its result, and sends it once', async () => {
  await open('needsYou');
  await sendFromNeedsYou();
  await show({ shown: 'review' });
  await openDoor();
  await waitFor(() => expect(dockedPanel()).not.toBeNull());
  expect(turn()?.phase).toBe('connecting');
  await agentConnects();
  await waitFor(() => expect(turn()?.phase).toBe('writing'));
  // The conversation shows what the person typed; what Atlas wrote around it opens on demand.
  expect(dockedPanel()).toHaveTextContent('The finance lead.');
  expect(dockedPanel()).not.toHaveTextContent("Record a person's answer");
  await inTalk(() => claude.talk.ask('a', { kind: 'write', file: '/somewhere/else.md', text: 'x', others: [] }));
  await waitFor(() => expect(turn()).toMatchObject({ phase: 'asking', waitKey: expect.any(String) }));
  await waitFor(() => expect(screen.getByTestId('talk-permission-allow')).toBeEnabled());
  fireEvent.click(screen.getByTestId('talk-permission-allow'));
  await waitFor(() => expect(turn()?.phase).toBe('writing'));
  disk.rows = disk.rows.slice(1);
  await agentEnds();
  await waitFor(() => expect(turn()).toMatchObject({ phase: 'settled', outcome: 'lost' }));
  expect(prompts()).toHaveLength(1);
  expect(claude.asksToOpen).toBe(1);
  // The page read its rows again at the turn's end, as after any turn of its dock.
  await waitFor(() => expect(screen.queryByText(ASKED)).toBeNull());
});

it('does not take a Needs you turn for its own: no second run, no outcome line, no draft lost', async () => {
  await open('review');
  await pick(ASKED);
  fireEvent.change(screen.getByTestId('answer-field'), { target: { value: 'half a thought' } });
  await show({ shown: 'needsYou' });
  await sendFromNeedsYou();
  await show({ shown: 'review' });
  await pick(REVIEWED);
  fireEvent.change(screen.getByTestId('answer-field'), { target: { value: 'Pat, since May' } });
  await openDoor();
  await agentConnects();
  await waitFor(() => expect(turn()?.phase).toBe('writing'));
  expect([...workRuns.read().runs.values()].filter((run) => run.kind === 'turn')).toHaveLength(1);
  disk.rows = disk.rows.slice(1);
  await agentEnds();
  await waitFor(() => expect(turn()?.phase).toBe('settled'));
  expect(screen.queryByTestId('unknowns-outcome')).toBeNull();
  await pick(REVIEWED);
  expect(screen.getByTestId('answer-field')).toHaveValue('Pat, since May');
});

it("sends Review's own settle and answer once each, after a Needs you turn and after Review was left", async () => {
  await open('needsYou');
  await sendFromNeedsYou();
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  await agentEnds();
  await waitFor(() => expect(turn()?.phase).toBe('settled'));

  await show({ shown: 'review' });
  await settle();
  await waitFor(() => expect(prompts()).toHaveLength(2));
  expect(prompts()[1]).toContain(UNREAD);
  // A turn Review started is Review's, never an answer turn.
  expect([...answerTurns.read().keys()]).toEqual([KEY]);
  await show({ shown: 'elsewhere' });
  await agentEnds();
  await show({ shown: 'review' });
  await answerOnReview('Pat, since May');
  await waitFor(() => expect(prompts()).toHaveLength(3));
  expect(prompts()[2]).toContain('Pat, since May');
  await agentEnds();
  expect(await screen.findByTestId('unknowns-outcome')).toHaveTextContent('recordedOpen');
  expect([...answerTurns.read().keys()]).toEqual([KEY]);
  expect(prompts()).toHaveLength(3);
});

it('sends nothing on return for a request Review was left with before the agent was ready', async () => {
  await open('review');
  await settle();
  await waitFor(() => expect(claude.starts).toBe(1));
  await show({ shown: 'elsewhere' });
  await waitFor(() => expect(toasts()).not.toEqual([]));
  expect(conversationRequests.read(ROOT)).toBeNull();
  expect(toasts()).toEqual(['connectStopped.bodysettle']);
  await show({ shown: 'review' });
  expect(await screen.findByTestId('unknowns-settle')).toBeEnabled();
  await answerOnReview('Pat, since May');
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain('Pat, since May');
});

it('gives back what was typed in its conversation when Review goes before the agent is ready', async () => {
  await open('review');
  await settle();
  await waitFor(() => expect(claude.starts).toBe(1));
  fireEvent.change(screen.getByTestId('agent-talk-panel').querySelector('textarea')!, { target: { value: 'Tidy the notes' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await screen.findByTestId('talk-starting-held');
  await show({ shown: 'elsewhere' });
  await waitFor(() => expect(toasts()).not.toEqual([]));
  expect(toasts()).toEqual(['connectStopped.bodyTidy the notes', 'connectStopped.bodysettle']);
  expect(prompts()).toHaveLength(0);
});

it('does not deny an answer that goes on when it gives back what was typed beside it', async () => {
  await open('needsYou');
  await sendFromNeedsYou();
  await show({ shown: 'review' });
  await openDoor();
  await waitFor(() => expect(dockedPanel()).not.toBeNull());
  fireEvent.change(screen.getByTestId('agent-talk-panel').querySelector('textarea')!, { target: { value: 'Tidy the notes' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await screen.findByTestId('talk-starting-held');
  await show({ shown: 'elsewhere' });
  await waitFor(() => expect(toasts()).toEqual(['requestNotSent.besideTidy the notes']));
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain('The finance lead.');
});

it('gives the settle back when its dock is closed before the agent is ready', async () => {
  await open('review');
  await settle();
  await waitFor(() => expect(claude.starts).toBe(1));
  fireEvent.click(screen.getByTestId('talk-dock-close'));
  await waitFor(() => expect(screen.getByTestId('unknowns-settle')).toBeEnabled());
  expect(conversationRequests.read(ROOT)).toBeNull();
  expect(prompts()).toHaveLength(0);
});

it("never sends another folder's request", async () => {
  await open('review');
  await settle();
  await waitFor(() => expect(claude.starts).toBe(1));
  disk.rows = [row('capabilities/other', 3, 'Which region is billed first?', 'question')];
  await show({ vault: vaultAt('/other') });
  await agentConnects();
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  expect(prompts()).toHaveLength(0);
});

const TYPED = 'Pat, since May';
const runPhases = () => [...workRuns.read().runs.values()].flatMap((entry) => (entry.kind === 'turn' ? [entry.run.phase] : []));
const crash = () => act(async () => body.crash());
const retryPanel = () => fireEvent.click(screen.getByRole('button', { name: /retry/i }));

it('gives the answer back when its panel throws while the agent connects, and never sends it', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await open('review');
  await answerOnReview(TYPED);
  await waitFor(() => expect(claude.starts).toBe(1));
  await crash();
  await waitFor(() => expect(screen.getByTestId('unknowns-record-answer')).toBeEnabled());
  expect(screen.getByTestId('answer-field')).toHaveValue(TYPED);
  expect(screen.getByTestId('unknowns-outcome')).toHaveTextContent('recordedOpen');
  expect(runPhases()).toEqual(['ended']);
  expect(conversationRequests.read(ROOT)).toBeNull();

  retryPanel();
  await agentConnects();
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  expect(prompts()).toHaveLength(0);
});

it('sends the next answer after its panel threw, with no Retry pressed first', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await open('review');
  await answerOnReview(TYPED);
  await waitFor(() => expect(claude.starts).toBe(1));
  await crash();
  await waitFor(() => expect(screen.getByTestId('unknowns-record-answer')).toBeEnabled());
  await answerOnReview('Sam, since June');
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain('Sam, since June');
});

it('ends the run as failed when its panel throws while the agent writes the answer', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await open('review');
  await answerOnReview(TYPED);
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  await crash();
  await waitFor(() => expect(runPhases()).toEqual(['ended']));
  expect(await screen.findByTestId('unknowns-outcome')).toHaveTextContent('recordedOpen');
  await pick(REVIEWED);
  fireEvent.change(screen.getByTestId('answer-field'), { target: { value: 'Sam' } });
  await waitFor(() => expect(screen.getByTestId('unknowns-record-answer')).toBeEnabled());
});

it('ends an answer the person cancels as stopped', async () => {
  await open('review');
  await answerOnReview(TYPED);
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  fireEvent.click(screen.getByTestId('talk-stop'));
  await waitFor(() => expect(runPhases()).toEqual(['stopped']));
});

const QUESTION = 'Why is that line open?';
/** A check that ended, then a question typed in its conversation. */
async function askInDock() {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await open('review');
  await settle();
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  await agentEnds();
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  fireEvent.change(screen.getByTestId('agent-talk-panel').querySelector('textarea')!, { target: { value: QUESTION } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(prompts()).toHaveLength(2));
}
const lastRun = () => {
  const entry = [...workRuns.read().runs.values()].at(-1);
  return entry?.kind === 'turn' ? entry.run : null;
};
const agentExits = () => inTalk(() => claude.dies());
const agentFails = () => inTalk(() => claude.finish({ kind: 'failed', by: 'server' }));

const leave = () => show({ shown: 'elsewhere' });
const closeDock = async () => fireEvent.click(screen.getByTestId('talk-dock-close'));
it.each([
  ['is answered while the person is on another screen', leave, agentEnds, 'answered'],
  ['fails while the person is on another screen', leave, agentFails, 'ended'],
  ['loses its agent while the person is on another screen', leave, agentExits, 'ended'],
  ['loses its conversation while the person is on another screen', leave, crash, 'ended'],
  ['is answered behind a closed dock', closeDock, agentEnds, 'answered'],
  ['loses its conversation behind a closed dock', closeDock, crash, 'ended'],
] as const)('says on a card that a typed question %s, and the card opens its conversation', async (_how, goAway, end, phase) => {
  await askInDock();
  await goAway();
  await waitFor(() => expect(lastRun()).toMatchObject({ door: 'typed-unverified', request: QUESTION, phase: 'running', card: 'open' }));
  await end();
  await waitFor(() => expect(lastRun()).toMatchObject({ phase, card: 'open', unseen: true }));
  expect(toasts()).toEqual([]);
  await show({ shown: 'review' });
  await openDoor();
  await waitFor(() => expect(screen.getByTestId('unknowns-agent-dock').closest('[inert]')).toBeNull());
  expect(lastRun()?.card).toBe('closed');
});

it('says nothing of a typed question whose end the person sees in the dock', async () => {
  await askInDock();
  await agentEnds();
  await waitFor(() => expect(lastRun()).toMatchObject({ door: 'typed-unverified', phase: 'answered', card: 'closed', unseen: false }));
});

it.each([
  ['a check on screen', false, () => {}],
  ['a check left running', false, leave],
  ['a typed question left running', true, leave],
] as const)('tells the agent once when the person presses Stop on the card of %s', async (_what, typed, goAway) => {
  if (typed) await askInDock();
  else {
    await open('review');
    await settle();
    await agentConnects();
    await waitFor(() => expect(prompts()).toHaveLength(1));
  }
  await goAway();
  act(() => {
    workRuns.stopRun(`turn:${lastRun()!.id}`);
    workRuns.stopRun(`turn:${lastRun()!.id}`);
  });
  await waitFor(() => expect(lastRun()?.phase).toBe('stopped'));
  expect(claude.talk.did.stopped).toHaveLength(1);
});

it('stops a check when the person switches folders, as its card then says', async () => {
  await open('review');
  await settle();
  await agentConnects();
  await waitFor(() => expect(prompts()).toHaveLength(1));
  act(() => workRuns.leaveFolder('another folder', Date.now()));
  await waitFor(() => expect(claude.talk.did.stopped).toHaveLength(1));
  await waitFor(() => expect(lastRun()).toMatchObject({ phase: 'switched', card: 'open' }));
});
