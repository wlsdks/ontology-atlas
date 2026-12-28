/** The open panel when the agent's sign-in goes and comes back: whoever looks, somebody or a way to choose somebody stands in it. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';

/** What the person's own `claude` says of its sign-in, once it has answered. */
const shell = vi.hoisted(() => ({ state: 'ready' as string, answered: Promise.resolve(), looks: 0 }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/agent-runtimes')>(),
  // The first look asks nobody for a sign-in, as in the app: it only finds the program.
  detectAgentRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AgentRuntimeStatus>[]> => {
    if (options?.probeLogin) {
      shell.looks += 1;
      await shell.answered;
    }
    return [{
      id: 'claude-acp', label: 'Claude Code', icon: null, brandInk: null, verified: true, cliPath: '/usr/local/bin/claude',
      state: (options?.probeLogin ? shell.state : 'login-unknown') as AgentRuntimeStatus['state'],
    }];
  },
}));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@tanstack/react-router', async (original) => ({ ...await original<typeof import('@tanstack/react-router')>(), useNavigate: () => () => {} }));

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { usePageTalk } from '@/views/home';
import { AgentTalkPanelKeeper, useAppTalk } from '@/widgets/agent-talk-panel';

import { TalkProvider } from './TalkProvider';
import { TalkSeat } from './TalkSeat';

const CORNER = { right: 24, line: 44, place: 'page' } as const;
const isScreenOnShow = () => true;
function Page({ page }: { page: string }) {
  usePageTalk({ corner: CORNER, listsRequests: false, page, isScreenOnShow });
  return null;
}
function Seat() {
  const { folder, screens } = useAppTalk();
  useLayoutEffect(() => screens.seat(), [screens]);
  const view = useSyncExternalStore(screens.subscribe, screens.read);
  return view && view.offer.folder === folder ? <TalkSeat key={folder} {...view} isOnShow host={null} visit={1} /> : null;
}
const vault = {
  agentActivityStatus: { kind: 'none' } as never, status: 'loaded', handle: { name: 'vault', rootPath: '/vault' } as unknown as FileSystemDirectoryHandle, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
} as const;
const App = ({ page }: { page: string }) => (
  <ToastProvider><TooltipProvider><FixedLocalVault vault={vault}>
    <AgentTalkPanelKeeper />
    <TalkProvider><Page key={page} page={page} /><Seat /></TalkProvider>
  </FixedLocalVault></TooltipProvider></ToastProvider>
);

const settle = () => act(async () => {});
/** The person goes in, so the chat is awake and the ways to choose somebody are due where nobody answers. */
async function openChat() {
  const view = render(<App page="library" />);
  await screen.findByTestId('agent-talk-panel');
  await settle();
  act(() => boxIn('agent-talk-panel').focus());
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  return view;
}
const boxIn = (panel: string) => screen.getByTestId(panel).querySelector('textarea')!;
const looksAgain = () => act(async () => announceAgentRuntimesChanged());
/** The panel of those who are chosen stays drawn while it is closed. */
const standsOpen = () => ({
  chat: screen.queryByTestId('agent-talk-panel') !== null,
  waysToChoose: screen.getByTestId('vault-agent-panel').dataset.agentPanelState === 'open' && screen.queryByTestId('agent-choose-connection') !== null,
});

beforeEach(() => {
  localStorage.clear();
  shell.state = 'ready';
  shell.answered = Promise.resolve();
  newClaude();
});
afterEach(resetPanel);

it.each(['login-needed', 'cli-missing'])('shows who else could answer, with the draft, as soon as the agent is found %s, and the chat again after that', async (state) => {
  await openChat();
  fireEvent.change(boxIn('agent-talk-panel'), { target: { value: 'What depends on refunds?' } });
  shell.state = state;
  await looksAgain();
  await waitFor(() => expect(standsOpen()).toEqual({ chat: false, waysToChoose: true }));
  expect(boxIn('vault-agent-panel')).toHaveValue('What depends on refunds?');

  shell.state = 'ready';
  await looksAgain();
  await waitFor(() => expect(standsOpen()).toEqual({ chat: true, waysToChoose: false }));
  expect(boxIn('agent-talk-panel')).toHaveValue('What depends on refunds?');
});

/** Holds back what `claude` says of its sign-in; the returned call lets it answer. */
function claudeThinksItOver() {
  const { promise, resolve } = Promise.withResolvers<void>();
  shell.answered = promise;
  return () => act(async () => resolve());
}
const comesBackToAtlas = () => act(async () => void window.dispatchEvent(new Event('focus')));
const isKeyPanelOpen = () => screen.getByTestId('vault-agent-panel').dataset.agentPanelState === 'open';

it('lets nobody stand in the chat once the agent, found at the start of the app, says it is signed out, on this screen and the next', async () => {
  shell.state = 'login-needed';
  let answers = claudeThinksItOver();
  const view = render(<App page="library" />);
  await screen.findByTestId('agent-talk-panel');
  await answers();
  await waitFor(() => expect([screen.queryByTestId('agent-talk-panel'), isKeyPanelOpen()]).toEqual([null, true]));

  // Known by now, so the next screen does not show the chat first and take it away.
  answers = claudeThinksItOver();
  view.rerender(<App page="review" />);
  await settle();
  expect([screen.queryByTestId('agent-talk-panel'), isKeyPanelOpen()]).toEqual([null, true]);
  await answers();
  expect([screen.queryByTestId('agent-talk-panel'), isKeyPanelOpen()]).toEqual([null, true]);
});

it('brings the chat back as the person returns from the terminal where they signed in, and looks no more while somebody answers', async () => {
  shell.state = 'login-needed';
  render(<App page="library" />);
  await waitFor(() => expect(isKeyPanelOpen()).toBe(true));
  await settle();
  shell.state = 'ready';
  await comesBackToAtlas();
  await waitFor(() => expect([screen.queryByTestId('agent-talk-panel') !== null, isKeyPanelOpen()]).toEqual([true, false]));
  const looks = shell.looks;
  await comesBackToAtlas();
  expect(shell.looks).toBe(looks);
});
