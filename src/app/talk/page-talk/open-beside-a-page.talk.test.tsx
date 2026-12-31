/** The app's talk over a terminal as a page is the first screen to show it: the panel stands open and nothing starts before the person goes in. */
import { act, render, screen } from '@testing-library/react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { talkOffer } from '@/tests/helpers/talk-offer';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/widgets/vault-agent-panel', async (original) => ({ ...await original<typeof import('@/widgets/vault-agent-panel')>(), VaultAgentPanel: () => null }));
vi.mock('@tanstack/react-router', async (original) => ({ ...await original<typeof import('@tanstack/react-router')>(), useNavigate: () => () => {} }));
vi.mock('../use-talk-runtimes', async () => {
  const { useState } = await import('react');
  const noop = () => {};
  const claude = { id: 'claude-acp', label: 'Claude Code', icon: null, brandInk: null };
  return {
    useTalkRuntimes: ({ setTalkPanelOpen }: { setTalkPanelOpen: (open: boolean) => void }) => {
      const [chatMounted, setChatMounted] = useState(false);
      const [agentOpeningRequest, setAgentOpeningRequest] = useState(null);
      return {
        chatMounted, setChatMounted, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startTalk: () => setTalkPanelOpen(true),
        agentOpeningRequest, setAgentOpeningRequest, agentRuntime: claude, agentRuntimes: [claude], agentRuntimeId: claude.id, agentRuntimesPending: false,
        chooseAgentRuntime: noop, setTalkPresentationVisible: noop,
      };
    },
  };
});

import { requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { usePageTalk } from '@/views/home';
import { AgentTalkPanelKeeper, talkOpenPreference, useAppTalk, useTalkScreen, type AskedBeside } from '@/widgets/agent-talk-panel';

import { TalkProvider } from '../TalkProvider';
import { TalkSeat } from '../TalkSeat';

const CORNER = { right: 24, line: 44, place: 'page' } as const;
const isScreenOnShow = () => true;
let talk: ReturnType<typeof useAppTalk>;
function Page() {
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  talk = useAppTalk();
  usePageTalk({ corner: CORNER, listsRequests: false, page: '/en/agents/', isScreenOnShow });
  return null;
}
function MapThatAsks({ asked }: { asked: AskedBeside | null }) {
  // eslint-disable-next-line react-hooks/globals -- as above
  talk = useAppTalk();
  useTalkScreen(talkOffer(talk.folder, { asked }));
  return null;
}
function Seat() {
  const { folder, screens } = useAppTalk();
  useLayoutEffect(() => screens.seat(), [screens]);
  const view = useSyncExternalStore(screens.subscribe, screens.read);
  return view && view.offer.folder === folder ? <TalkSeat key={folder} {...view} isOnShow host={null} visit={1} entriesOnArrival={screens.entriesOnArrival()} /> : null;
}
const vaultOf = (rootPath: string) => ({
  agentActivityStatus: { kind: 'none' } as never, status: 'loaded', handle: { name: rootPath.slice(1), rootPath } as unknown as FileSystemDirectoryHandle, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
}) as const;
const App = ({ folder, map = false, asked = null, seated = true }: { folder: string; map?: boolean; asked?: AskedBeside | null; seated?: boolean }) => (
  <ToastProvider><TooltipProvider><FixedLocalVault vault={vaultOf(folder)}>
    <AgentTalkPanelKeeper />
    <TalkProvider>{map ? <MapThatAsks asked={asked} /> : <Page />}{seated ? <Seat /> : null}</TalkProvider>
  </FixedLocalVault></TooltipProvider></ToastProvider>
);
async function openPage(folder: string) {
  const view = render(<App folder={folder} />);
  await screen.findByTestId('agent-talk-panel');
  await act(async () => {});
  return view;
}
const box = () => screen.getByTestId('agent-talk-panel').querySelector('textarea')!;

let claude: ReturnType<typeof newClaude>;
/** `starting` while nobody went in: no conversation is begun. */
const stands = () => [screen.getByTestId('agent-talk-panel').getAttribute('data-talk-status'), claude.asksToOpen];
beforeEach(() => {
  localStorage.clear();
  claude = newClaude();
});
afterEach(resetPanel);

it('starts nothing and takes no focus as it comes open, and starts one agent as the person opens it again', async () => {
  await openPage('/vault');
  expect(stands()).toEqual(['starting', 0]);
  expect(document.activeElement).toBe(document.body);
  await act(async () => talk.screens.press('turns'));
  await act(async () => talk.screens.press('turns'));
  await waitFor(() => expect(stands()).toEqual(['ready', 0]));
  await waitFor(() => expect(document.activeElement).toBe(box()));
});

it('takes a page’s press for one of its agents: comes open and gives the message box the keyboard', async () => {
  await openPage('/vault');
  await act(async () => talk.screens.press('turns'));
  await act(async () => talk.screens.press('turns'));
  await waitFor(() => expect(document.activeElement).toBe(box()));
  await act(async () => talk.screens.press('turns'));
  act(() => (document.activeElement as HTMLElement).blur());
  expect(talkOpenPreference.read()).toBe(false);
  let taken: boolean[] = [];
  await act(async () => { taken = [requestAgentChat('claude-acp', 'Look at the map'), requestAgentChat('goose'), requestAgentChat(null)]; });
  expect(taken, 'words, an agent it does not list, and any agent are the map’s').toEqual([false, false, false]);
  expect(talkOpenPreference.read()).toBe(false);
  await act(async () => { taken = [requestAgentChat('claude-acp')]; });
  expect(taken).toEqual([true]);
  expect(talkOpenPreference.read()).toBe(true);
  await waitFor(() => expect(document.activeElement).toBe(box()));
});

it('puts a page’s draft about the open folder into the message box and sends nothing', async () => {
  const view = await openPage('/vault');
  let taken: boolean[] = [];
  await act(async () => { taken = [requestAgentChat(null, 'Merge the checks', '/other', 'draft'), requestAgentChat(null, 'Merge the checks', '/vault', 'send')]; });
  expect(taken, 'another folder, and words to send at once, are the map’s').toEqual([false, false]);
  await act(async () => { taken = [requestAgentChat(null, 'Merge the checks', '/vault', 'draft')]; });
  expect(taken).toEqual([true]);
  await waitFor(() => expect(box().value).toBe('Merge the checks'));
  await waitFor(() => expect(document.activeElement).toBe(box()));
  expect(claude.asksToOpen, 'the person reads it and sends it').toBe(0);
  view.rerender(<App folder="/other" />);
  await screen.findByTestId('agent-talk-panel');
  await act(async () => {});
  expect(box().value).toBe('');
});

it('gives the message box the keyboard for a press made before the panel was drawn, and only for that press', async () => {
  const view = render(<App folder="/vault" seated={false} />);
  await act(async () => { requestAgentChat('claude-acp'); });
  view.rerender(<App folder="/vault" />);
  await screen.findByTestId('agent-talk-panel');
  await waitFor(() => expect(document.activeElement).toBe(box()));
  act(() => (document.activeElement as HTMLElement).blur());
  view.rerender(<App folder="/other" />);
  await screen.findByTestId('agent-talk-panel');
  await act(async () => {});
  expect(document.activeElement).toBe(document.body);
});

it('forgets that the person went in as another folder opens, so coming back starts nothing', async () => {
  const view = await openPage('/vault');
  act(() => box().focus());
  await waitFor(() => expect(stands()).toEqual(['ready', 0]));
  for (const folder of ['/other', '/vault']) {
    act(() => (document.activeElement as HTMLElement).blur());
    view.rerender(<App folder={folder} />);
    await screen.findByTestId('agent-talk-panel');
    await act(async () => {});
  }
  expect(stands()).toEqual(['starting', 0]);
});

const HIDDEN = 'Look at the refund rule and answer in two lines.';
const beside = (): AskedBeside => ({ key: 'question:1', label: 'Who refunds?', goesOn: true, refuse: vi.fn(), reports: {} });

it.each([
  ['the map gives way to a page', '/vault', false],
  ['another folder opens on the map', '/other', true],
])('gives a question back once to what asked it, and tells no other conversation, as %s', async (_when, folder, map) => {
  const asked = beside();
  claude.holdStarts();
  const view = render(<App folder="/vault" map asked={asked} />);
  await act(async () => talk.runtimes.setAgentOpeningRequest({ text: HIDDEN, nonce: map ? 41_002 : 41_001 }));
  await waitFor(() => expect(claude.starts).toBeGreaterThan(0));
  view.rerender(<App folder={folder} map={map} />);
  await waitFor(() => expect(asked.refuse).toHaveBeenCalledOnce());
  await act(async () => claude.isReady());
  if (!map) {
    act(() => box().focus());
    await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  }
  await act(async () => {});
  expect(claude.asksToOpen).toBe(0);
  expect(asked.refuse).toHaveBeenCalledOnce();
});
