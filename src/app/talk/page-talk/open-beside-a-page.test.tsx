/** The app's talk as a page is the first screen to show it: the panel stands open and nothing starts before the person goes in. */
import { act, render, screen } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { bridge, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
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
    useTalkRuntimes: ({ setAcpChatOpen }: { setAcpChatOpen: (open: boolean) => void }) => {
      const [chatMounted, setChatMounted] = useState(false);
      const [agentOpeningRequest, setAgentOpeningRequest] = useState(null);
      return {
        chatMounted, setChatMounted, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startAcpSession: () => setAcpChatOpen(true),
        agentOpeningRequest, setAgentOpeningRequest, acpRuntime: claude, acpRuntimes: [claude], acpRuntimeId: claude.id, acpRuntimesPending: false,
        chooseAcpRuntime: noop, setAcpPresentationVisible: noop,
      };
    },
  };
});

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { usePageTalk } from '@/views/home';
import { AcpChatPanelKeeper, useAppTalk } from '@/widgets/acp-chat-panel';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { TalkProvider } from '../TalkProvider';
import { TalkSeat } from '../TalkSeat';

const CORNER = { right: 24, line: 44 };
const isScreenOnShow = () => true;
let talk: ReturnType<typeof useAppTalk>;
function Page() {
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  talk = useAppTalk();
  usePageTalk({ corner: CORNER, listsRequests: false, page: '/en/agents/', isScreenOnShow });
  return null;
}
function Seat() {
  const { folder, screens } = useAppTalk();
  const view = useSyncExternalStore(screens.subscribe, screens.read);
  return view && view.offer.folder === folder ? <TalkSeat key={folder} {...view} isOnShow host={null} visit={1} /> : null;
}
const vaultOf = (rootPath: string) => ({
  agentActivityStatus: { kind: 'none' } as never, status: 'loaded', handle: { name: rootPath.slice(1), rootPath } as unknown as FileSystemDirectoryHandle, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
}) as const;
const App = ({ folder }: { folder: string }) => (
  <ToastProvider><TooltipProvider><FixedLocalVault vault={vaultOf(folder)}>
    <AcpChatPanelKeeper />
    <TalkProvider><Page /><Seat /></TalkProvider>
  </FixedLocalVault></TooltipProvider></ToastProvider>
);
async function openPage(folder: string) {
  const view = render(<App folder={folder} />);
  await screen.findByTestId('acp-chat-panel');
  await act(async () => {});
  return view;
}
const box = () => screen.getByTestId('acp-chat-panel').querySelector('textarea')!;

beforeEach(() => localStorage.clear());
afterEach(async () => {
  await resetPanelHarness();
  keptPanels.reset();
});

it('starts nothing and takes no focus as it comes open, and starts one agent as the person opens it again', async () => {
  await openPage('/vault');
  expect([bridge.starts, bridge.sent]).toEqual([0, []]);
  expect(document.activeElement).toBe(document.body);
  await act(async () => talk.screens.press('turns'));
  await act(async () => talk.screens.press('turns'));
  await waitFor(() => expect(bridge.starts).toBe(1));
  await waitFor(() => expect(document.activeElement).toBe(box()));
});

it('forgets that the person went in as another folder opens, so coming back starts nothing', async () => {
  const view = await openPage('/vault');
  act(() => box().focus());
  await waitFor(() => expect(bridge.starts).toBe(1));
  for (const folder of ['/other', '/vault']) {
    act(() => (document.activeElement as HTMLElement).blur());
    view.rerender(<App folder={folder} />);
    await screen.findByTestId('acp-chat-panel');
    await act(async () => {});
  }
  expect(bridge.starts).toBe(1);
});
