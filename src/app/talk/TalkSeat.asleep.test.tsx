/** The talk that stands open as the app opens: no process starts before the person goes in, and a start that fails keeps their words. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { bridge, emit, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { talkOffer } from '@/tests/helpers/talk-offer';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/widgets/analysis-workbench', () => ({ AnalysisWorkbench: ({ conversation }: { conversation: ReactNode }) => conversation }));
vi.mock('@/widgets/vault-agent-panel', () => ({ VaultAgentPanel: () => null }));

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AcpChatPanelKeeper, type FolderCounts } from '@/widgets/acp-chat-panel';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { TalkSeat } from './TalkSeat';

const noop = () => {};
const CLAUDE = { id: 'claude-acp', label: 'Claude Code', icon: null, brandInk: null };
const CODEX = { id: 'codex-acp', label: 'Codex', icon: null, brandInk: null };
const MAPPED: FolderCounts = { concepts: 40, toReview: 58, changedLately: 0, latelyDays: 1 };

function OpenTalk({ counts }: { counts: FolderCounts }) {
  const [hasEntered, setEntered] = useState(false);
  const [acpChatOpen, setAcpChatOpen] = useState(false);
  const [runtime, setRuntime] = useState(CLAUDE);
  const runtimes = {
    chatMounted: true, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startAcpSession: () => setAcpChatOpen(true), setChatMounted: noop,
    agentOpeningRequest: null, setAgentOpeningRequest: noop, acpRuntime: runtime, acpRuntimes: [CLAUDE, CODEX], chooseAcpRuntime: (id: string) => setRuntime(id === CODEX.id ? CODEX : CLAUDE), setAcpPresentationVisible: noop,
  };
  const offer = talkOffer('/vault', { hasEntered, enter: () => setEntered(true), counts, returnedOnItsOwn: true });
  return <TalkSeat offer={offer} doors={{ acpDockFrameOpen: true, acpChatOpen, vaultAgentOpen: false }} runtimes={runtimes} isOnShow host={null} visit={1} />;
}
const vault = {
  status: 'loaded', handle: null, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
} as const;
async function openApp(counts = MAPPED) {
  render(
    <ToastProvider><TooltipProvider><FixedLocalVault vault={vault}>
      <AcpChatPanelKeeper />
      <OpenTalk counts={counts} />
    </FixedLocalVault></TooltipProvider></ToastProvider>,
  );
  await screen.findByTestId('talk-first-words');
  await act(async () => {});
}
const box = () => screen.getByTestId('acp-chat-panel').querySelector('textarea')!;
const isAsked = (method: string) => bridge.sent.some((sent) => sent.method === method);

afterEach(async () => {
  vi.useRealTimers();
  await resetPanelHarness();
  keptPanels.reset();
});

it('starts no process while the open panel is only looked at, and starts one as the box is entered', async () => {
  await openApp();
  expect(bridge.sent).toEqual([]);
  expect(screen.getByTestId('acp-chat-says')).toHaveTextContent('folderTalk.foot.asleep');
  act(() => box().focus());
  await waitFor(() => expect(isAsked('initialize')).toBe(true));
});

it('goes on saying how to begin, with nothing to stop, however long the open panel is only looked at', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await openApp();
  act(() => vi.advanceTimersByTime(60_000));
  expect(screen.getByTestId('acp-chat-says')).toHaveTextContent('folderTalk.foot.asleep');
  expect(screen.queryByTestId('acp-chat-stop-connecting')).toBeNull();
  expect(bridge.sent).toEqual([]);
});

it('lets the person choose who answers before anything starts, and says who will', async () => {
  await openApp();
  const says = () => screen.getByTestId('acp-chat-says');
  expect(says()).toHaveTextContent('Claude Code');
  fireEvent.click(screen.getByRole('combobox', { name: 'runtimePicker' }));
  expect(says(), 'looking at the choices is no press on the box').toHaveTextContent('folderTalk.foot.asleep');
  fireEvent.click(screen.getByRole('option', { name: 'Codex' }));
  await waitFor(() => expect(says()).toHaveTextContent('Codex'));
  await act(async () => {});
  expect(says()).toHaveTextContent('folderTalk.foot.asleep');
  expect(bridge.sent).toEqual([]);
  act(() => box().focus());
  await waitFor(() => expect(isAsked('initialize')).toBe(true));
});

it('puts a pressed question in the box and leaves out what counts nothing', async () => {
  await openApp();
  const questions = [...screen.getByTestId('talk-first-words').querySelectorAll('button')];
  expect(questions.map((row) => row.textContent)).toEqual(['folderTalk.ask.review', 'folderTalk.ask.oddest'].map((key) => expect.stringContaining(key.split('.').at(-1)!)));
  fireEvent.click(questions[0]!);
  expect(box().value).toContain('review');
  await waitFor(() => expect(isAsked('initialize')).toBe(true));
});

it('says a failed start in one line, with the words sent meanwhile back in the box', async () => {
  await openApp();
  act(() => box().focus());
  await waitFor(() => expect(isAsked('initialize')).toBe(true));
  fireEvent.change(box(), { target: { value: 'Which rule broke?' } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await act(async () => emit({ jsonrpc: '2.0', id: bridge.sent.find(({ method }) => method === 'initialize')?.id, error: { code: -32000, message: 'boom' } }));
  expect(await screen.findByTestId('talk-start-failed')).toHaveTextContent('folderTalk.failed.start');
  expect(box().value).toBe('Which rule broke?');
  expect(screen.getByTestId('acp-chat-says')).toHaveTextContent('folderTalk.foot.unsent');
});
