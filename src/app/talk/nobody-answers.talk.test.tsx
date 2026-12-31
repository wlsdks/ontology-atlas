/** The open panel when the agent's sign-in goes and comes back: whoever looks, somebody or a way to choose somebody stands in it. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, say, talkNow, transcript, waitFor, write } from '@/tests/helpers/panel-over-talk';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import type { TalkOpened } from '@/features/agent-talk/model/talk/talk-contract';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { keptPanels } from '@/widgets/agent-talk-panel/model/kept-panels';

/** What the person's own `claude` says of its sign-in, once it has answered. */
const shell = vi.hoisted(() => ({ state: 'ready' as string, codex: 'cli-missing' as string, answered: Promise.resolve(), looks: 0 }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', async (original) => ({
  ...await original<typeof import('@/shared/lib/agent-chat/agent-runtimes')>(),
  // The first look asks nobody for a sign-in, as in the app: it only finds the program.
  detectAgentRuntimes: async (options?: { probeLogin?: boolean }): Promise<Partial<AgentRuntimeStatus>[]> => {
    if (options?.probeLogin) {
      shell.looks += 1;
      await shell.answered;
    }
    const found = { icon: null, brandInk: null, verified: true };
    return [
      { ...found, id: 'claude-acp', label: 'Claude Code', cliPath: '/usr/local/bin/claude', state: (options?.probeLogin ? shell.state : 'login-unknown') as AgentRuntimeStatus['state'] },
      { ...found, id: 'codex-acp', label: 'Codex', cliPath: null, state: shell.codex as AgentRuntimeStatus['state'] },
    ];
  },
}));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
// The file that tells other programs of a turn.
vi.mock('@/views/home/lib/agent/agent-heartbeat', async (original) => ({
  ...await original<typeof import('@/views/home/lib/agent/agent-heartbeat')>(), createVaultAgentHeartbeatStore: () => ({ write: async () => {}, clear: async () => {} }),
}));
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
  return view && view.offer.folder === folder ? <TalkSeat key={folder} {...view} isOnShow host={null} visit={1} entriesOnArrival={screens.entriesOnArrival()} /> : null;
}
const vault = {
  agentActivityStatus: { kind: 'none' } as never, status: 'loaded', handle: { name: 'vault', rootPath: '/vault' } as unknown as FileSystemDirectoryHandle, refresh: async () => {}, example: false, fileHandles: new Map(),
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
  waysToChoose: screen.queryByTestId('vault-agent-panel')?.dataset.agentPanelState === 'open' && screen.queryByTestId('agent-choose-connection') !== null,
});

beforeEach(() => {
  localStorage.clear();
  Object.assign(shell, { state: 'ready', codex: 'cli-missing', answered: Promise.resolve() });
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
/** It is loaded only when it is wanted, so until then it is as good as closed. */
const isKeyPanelOpen = () => screen.queryByTestId('vault-agent-panel')?.dataset.agentPanelState === 'open';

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

describe('a chat in this folder outlives a missing sign-in', () => {
  const chatStands = () => {
    expect([screen.getByTestId('agent-talk-panel').getAttribute('data-runtime-id') ?? 'claude-acp', isKeyPanelOpen()]).toEqual(['claude-acp', false]);
    expect(transcript()).toContain('Write it down.');
  };
  const chatted = async () => {
    const view = await openChat();
    const claude = talkNow.claude!;
    await say(claude, 'Write it down.');
    return { view, claude };
  };
  const isRefusedNow = (claude: ReturnType<typeof newClaude>) => {
    claude.talk.next.open = { kind: 'refused', why: 'talk-open-did-not-start' };
  };

  it.each(['cli-missing', 'ready'])('on this screen and the next, with its draft, while Codex is %s, and its next message says that it did not start and is given back', async (codex) => {
    shell.codex = codex;
    const { view, claude } = await chatted();
    await inTalk(() => claude.finish());
    write('And the rest?');
    shell.state = 'login-needed';
    await looksAgain();
    await settle();
    chatStands();
    view.rerender(<App page="review" />);
    await settle();
    await settle();
    chatStands();
    expect(boxIn('agent-talk-panel')).toHaveValue('And the rest?');

    isRefusedNow(claude);
    await inTalk(() => claude.dies());
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(screen.getByTestId('talk-error')).toBeInTheDocument());
    chatStands();
    expect(boxIn('agent-talk-panel')).toHaveValue('And the rest?');
  });

  it('while its first message is still on its way', async () => {
    await openChat();
    const claude = talkNow.claude!;
    const { promise, resolve } = Promise.withResolvers<TalkOpened>();
    claude.talk.next.open = promise;
    write('Write it down.');
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(claude.talk.did.opened).toHaveLength(1));
    shell.state = 'login-needed';
    await looksAgain();
    await settle();
    chatStands();
    await act(async () => resolve({ kind: 'refused', why: 'talk-open-did-not-start' }));
    expect(boxIn('agent-talk-panel')).toHaveValue('Write it down.');
  });

  it('also where the app starts while it is signed out', async () => {
    const { view, claude } = await chatted();
    await inTalk(() => claude.finish());
    view.unmount();
    keptPanels.reset();
    shell.state = 'login-needed';
    shell.codex = 'ready';
    render(<App page="library" />);
    await settle();
    await waitFor(() => expect(isKeyPanelOpen()).toBe(false));
    act(() => boxIn('agent-talk-panel').focus());
    await waitFor(chatStands);
  });
});
