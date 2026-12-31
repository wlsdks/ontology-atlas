/** The talk over a terminal that stands open as the app opens: a kept conversation is there at once, and no terminal opens before the person's first message. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { talkOffer } from '@/tests/helpers/talk-offer';
import { lineOf, saidOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/widgets/analysis-workbench', () => ({ AnalysisWorkbench: ({ conversation }: { conversation: ReactNode }) => conversation }));
vi.mock('@/widgets/vault-agent-panel', () => ({ VaultAgentPanel: () => null }));

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AgentTalkPanelKeeper, type FolderCounts } from '@/widgets/agent-talk-panel';

import { TalkSeat } from './TalkSeat';

const noop = () => {};
const CLAUDE = { id: 'claude-acp', label: 'Claude Code', icon: null, brandInk: null };
const CODEX = { id: 'codex-acp', label: 'Codex', icon: null, brandInk: null };
const MAPPED: FolderCounts = { concepts: 40, toReview: 58, changedLately: 0, latelyDays: 1 };

/** As the panel's way in ends, which is when its session starts. */
let panelIsIn: (() => void) | null = null;
function OpenTalk({ counts, isPressedOpen }: { counts: FolderCounts; isPressedOpen: boolean | 'atOnce' }) {
  const [hasEntered, setEntered] = useState(isPressedOpen !== false);
  const [talkPanelOpen, setTalkPanelOpen] = useState(isPressedOpen === 'atOnce');
  const [runtime, setRuntime] = useState(CLAUDE);
  const runtimes = {
    chatMounted: true, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startTalk: () => { if (isPressedOpen) panelIsIn = () => setTalkPanelOpen(true); else setTalkPanelOpen(true); }, setChatMounted: noop,
    agentOpeningRequest: null, setAgentOpeningRequest: noop, agentRuntime: runtime, agentRuntimes: [CLAUDE, CODEX], chooseAgentRuntime: (id: string) => setRuntime(id === CODEX.id ? CODEX : CLAUDE), setTalkPresentationVisible: noop,
  };
  const offer = talkOffer('/vault', { hasEntered, enter: () => setEntered(true), counts, returnedOnItsOwn: true });
  return <TalkSeat offer={offer} doors={{ talkDockFrameOpen: true, talkPanelOpen, vaultAgentOpen: false }} runtimes={runtimes} isOnShow host={null} visit={1} entriesOnArrival={0} />;
}
const vault = {
  status: 'loaded', handle: null, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
} as const;
function draw(counts = MAPPED, isPressedOpen: boolean | 'atOnce' = false) {
  render(
    <ToastProvider><TooltipProvider><FixedLocalVault vault={vault}>
      <AgentTalkPanelKeeper />
      <OpenTalk counts={counts} isPressedOpen={isPressedOpen} />
    </FixedLocalVault></TooltipProvider></ToastProvider>,
  );
}
async function openApp(counts = MAPPED) {
  draw(counts);
  await screen.findByTestId('talk-first-words');
  await act(async () => {});
}
const box = () => screen.getByTestId('agent-talk-panel').querySelector('textarea')!;
const status = () => screen.getByTestId('agent-talk-panel').getAttribute('data-talk-status');
const nothing = () => expect([status(), claude.asksToOpen]).toEqual(['starting', 0]);

let claude: ReturnType<typeof newClaude>;
beforeEach(() => {
  claude = newClaude();
  panelIsIn = null;
});
afterEach(async () => {
  vi.useRealTimers();
  await resetPanel();
});

it('opens no terminal while the open panel is only looked at, nor as the box is entered, but with the first message', async () => {
  await openApp();
  nothing();
  act(() => box().focus());
  await waitFor(() => expect(status()).toBe('ready'));
  expect(claude.asksToOpen).toBe(0);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  fireEvent.change(box(), { target: { value: 'Which rule broke?' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.asked).toEqual(['Which rule broke?']));
  expect(claude.asksToOpen).toBe(1);
});

it('goes on saying how to begin, with nothing to stop, however long the open panel is only looked at', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openApp();
  act(() => vi.advanceTimersByTime(60_000));
  expect(screen.getByTestId('talk-says')).toHaveTextContent('folderTalk.foot.asleep');
  expect(screen.queryByTestId('talk-stop-connecting')).toBeNull();
  nothing();
});

it('lets the person choose who answers before anything starts, and says who will', async () => {
  await openApp();
  const says = () => screen.getByTestId('talk-says');
  expect(says()).toHaveTextContent('Claude Code');
  fireEvent.click(screen.getByTestId('talk-runtime'));
  expect(says(), 'looking at the choices is no press on the box').toHaveTextContent('folderTalk.foot.asleep');
  fireEvent.click(within(screen.getByRole('group', { name: 'Codex' })).getAllByRole('option')[0]!);
  await waitFor(() => expect(box(), 'the one picked is there to be written to').toHaveFocus());
  await waitFor(() => expect(status()).toBe('ready'));
  expect(screen.getByTestId('talk-runtime')).toHaveTextContent('Codex');
  expect(claude.asksToOpen).toBe(0);
});

it('wakes at a pressed question, which waits in the box to be sent', async () => {
  await openApp();
  nothing();
  const questions = [...screen.getByTestId('talk-first-words').querySelectorAll('button')];
  expect(questions.map((row) => row.textContent), 'nothing changed lately, so that is not asked about').toEqual([expect.stringContaining('review'), expect.stringContaining('oddest')]);
  fireEvent.click(questions[0]!);
  expect(box().value).toContain('review');
  await waitFor(() => expect(status()).toBe('ready'));
  await act(async () => {});
  expect(claude.asksToOpen).toBe(0);
});

describe('where the folder has a talk of before', () => {
  const said = { stands: 'answered', turns: [turnOf('turn-1')], lines: [lineOf('person-1', { kind: 'person', text: 'What is a launch?', added: null, written: 'here' }, 'turn-1'), lineOf('w1', saidOf('A day.'), 'turn-1')] } satisfies Parameters<typeof claude.talk.keep>[1];

  it('shows it at once, without the first words before it, and starts nothing for it', async () => {
    claude.talk.keep('c-1', said);
    const seen = new MutationObserver(() => { hasGreeted ||= screen.queryByTestId('talk-first-words') !== null; });
    let hasGreeted = false;
    seen.observe(document.body, { childList: true, subtree: true });
    draw();
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveTextContent('A day.'));
    seen.disconnect();
    expect(hasGreeted).toBe(false);
    expect(document.activeElement, 'the person has not gone in').toBe(document.body);
    expect([claude.asksToOpen, claude.talk.did.ended]).toEqual([0, []]);
  });

  it.each([['alone', false], ['beside an agent that no panel shows', true]])('draws no first words before it while the panel a press opened comes in: %s', async (_beside, isBeside) => {
    claude.talk.keep('c-1', isBeside ? { ...said, stands: 'works' } : said, isBeside ? { terminal: 'terminal-of-one' } : undefined);
    if (isBeside) claude.talk.keep('c-2', { ...said, stands: 'works' }, { terminal: 'terminal-of-two' });
    let hasGreeted = false;
    const seen = new MutationObserver(() => { hasGreeted ||= screen.queryByTestId('talk-first-words') !== null; });
    seen.observe(document.body, { childList: true, subtree: true });
    draw(MAPPED, true);
    await waitFor(() => expect(panelIsIn).not.toBeNull());
    await act(async () => {});
    expect(screen.queryByTestId('talk-first-words')).toBeNull();
    await act(async () => panelIsIn!());
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveTextContent('A day.'));
    seen.disconnect();
    expect(hasGreeted).toBe(false);
  });

  it('stays empty until its rows are there where the session starts as soon as the panel is drawn', async () => {
    claude.talk.keep('c-1', said);
    let read = noop;
    claude.talk.next.show = new Promise((resolve) => { read = resolve; });
    const SAYS_IT_STARTS = ['talk-starting', 'talk-stop-connecting', 'talk-first-words'] as const;
    const drawn = new Set<string>();
    const seen = new MutationObserver(() => {
      for (const id of SAYS_IT_STARTS) if (screen.queryByTestId(id)) drawn.add(id);
      if (screen.queryByText(/folderTalk\.foot/)) drawn.add('the foot');
    });
    seen.observe(document.body, { childList: true, subtree: true });
    draw(MAPPED, 'atOnce');
    await waitFor(() => expect(claude.talk.did.shown).toEqual(['c-1']));
    await act(async () => {});
    await act(async () => read());
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveTextContent('A day.'));
    seen.disconnect();
    expect([...drawn]).toEqual([]);
  });

  it('waits for the person where another agent runs in the folder that no panel shows, for going on would end that', async () => {
    claude.talk.keep('c-1', { ...said, stands: 'works' }, { terminal: 'terminal-of-one' });
    claude.talk.keep('c-2', { ...said, stands: 'works' }, { terminal: 'terminal-of-two' });
    await openApp();
    nothing();
    expect(claude.talk.did).toMatchObject({ shown: [], ended: [] });
  });
});

it('says why no terminal opened, with the words of that first message back in the box', async () => {
  claude = newClaude({ refuses: () => 'talk-open-did-not-start' });
  await openApp();
  act(() => box().focus());
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  fireEvent.change(box(), { target: { value: 'Which rule broke?' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'error'));
  expect(box()).toHaveValue('Which rule broke?');
  expect(claude.asked).toEqual([]);
  expect(screen.getByTestId('talk-start-failed')).toHaveTextContent('folderTalk.failed.start');
  expect(screen.queryByTestId('talk-error')).toBeNull();
  fireEvent.click(screen.getByTestId('talk-start-again'));
  await waitFor(() => expect(screen.queryByTestId('talk-start-failed')).toBeNull());
  await act(async () => {});
  if (claude.asksToOpen === 1) fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(screen.getByTestId('talk-error'), 'a second time it says all').toHaveAttribute('data-trouble', 'talkOpen'));
});

it('says the cause at once where trying again would change nothing', async () => {
  claude = newClaude({ refuses: () => 'talk-open-no-such-model' });
  await openApp();
  act(() => box().focus());
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  fireEvent.change(box(), { target: { value: 'Which rule broke?' } });
  fireEvent.click(screen.getByTestId('talk-send'));
  expect(await screen.findByTestId('talk-error')).toHaveAttribute('data-trouble', 'talkOpen');
});

it('says how to begin as a press opens the panel of a folder with no talk, before its way in has ended', async () => {
  draw(MAPPED, true);
  expect(await screen.findByTestId('talk-first-words')).toBeVisible();
  expect(status()).toBe('starting');
});
