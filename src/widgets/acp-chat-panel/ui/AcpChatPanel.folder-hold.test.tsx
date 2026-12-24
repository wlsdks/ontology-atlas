/**
 * A conversation left while its permission card waits holds its folder until its turn ends: another
 * conversation of the folder is seated, starts no agent, and starts by itself once the turn is over.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  answerFor,
  bootSession,
  bridge,
  emit,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { TURN_STOP_GRACE_MS } from '@/features/acp-session/model/use-acp-session';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});


const ASKED = 'project:/vault:claude-acp';
const NEXT = 'unknowns:/vault:claude-acp';

function App({ seat, enabled = true }: { seat: string | null; enabled?: boolean }) {
  return (
    <>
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
          sessionEnabled={enabled}
        />
      ) : null}
    </>
  );
}

const sentOf = (method: string) => bridge.sent.filter((message) => message.method === method);
const keys = () => keptPanels.read().map((panel) => panel.key);
/** Lets every promise and effect a change set off run out, where the claim is that nothing happens. */
const settled = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); });

/** The first conversation asks for permission in `request`, and the person goes to a screen with none. */
async function leaveOnItsCard(request: Record<string, unknown>, { inTurn = true } = {}) {
  const view = render(<App seat={ASKED} />);
  await waitFor(() => expect(sentOf('initialize')).toHaveLength(1));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sentOf('session/new')).toHaveLength(1));
  replyTo('session/new', { sessionId: 's-1' });
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  if (inTurn) await startUserTurn('Look at the shop.');
  emit(request);
  await screen.findByTestId('acp-permission-card');
  view.rerender(<App seat={null} />);
  await waitFor(() => expect(keptPanels.read()[0]).toMatchObject({ key: ASKED, seated: false, waiting: true }));
  return view;
}

afterEach(async () => {
  vi.useRealTimers();
  await resetPanelHarness();
  keptPanels.reset();
});

describe('a conversation left while its card waits', () => {
  it.each(['a dock opened at once', 'a dock whose session opens later'])('stays unanswered and alive beside %s, which starts no agent', async (how) => {
    const view = await leaveOnItsCard(permissionRequest('/somewhere/else.md', 101));
    if (how === 'a dock whose session opens later') view.rerender(<App seat={NEXT} enabled={false} />);
    view.rerender(<App seat={NEXT} />);
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderWaiting');
    await settled();
    expect(keys()).toEqual([ASKED, NEXT]);
    expect(answerFor(101), 'nobody answered the card').toBeUndefined();
    expect(bridge.stopped).toEqual([]);
    expect(bridge.starts).toBe(1);

    view.rerender(<App seat={ASKED} />);
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));
    await waitFor(() => expect(answerFor(101)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  });

  it('answered from another screen, runs its turn to the end before the next conversation starts', async () => {
    const view = await leaveOnItsCard(permissionRequest('/somewhere/else.md', 102, 'read'));
    view.rerender(<App seat={NEXT} />);
    await screen.findByTestId('acp-folder-busy');
    await waitFor(() => expect(chatWaits.read().has('s-1:102')).toBe(true));
    act(() => expect(chatWaits.respond('s-1:102', 'allow_once')).toBe('sent'));
    await waitFor(() => expect(answerFor(102)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    await settled();
    expect(screen.getByTestId('acp-folder-busy')).toHaveTextContent('folderBusy');
    expect(bridge.stopped, 'the answered agent was ended').toEqual([]);
    expect(bridge.starts, 'a second agent started beside the answered one').toBe(1);

    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(screen.queryByTestId('acp-folder-busy')).toBeNull();
    expect(keys()).toEqual([NEXT]);
    expect(bridge.stopped).toHaveLength(1);
  });

  it('is really ended by Stop in the next conversation, which then starts', async () => {
    const view = await leaveOnItsCard(permissionRequest('/somewhere/else.md', 103));
    view.rerender(<App seat={NEXT} />);
    fireEvent.click(await screen.findByTestId('acp-folder-busy-stop'));
    await waitFor(() => expect(answerFor(103)).toEqual({ outcome: 'cancelled' }));
    await waitFor(() => expect(sentOf('session/cancel')).toHaveLength(1));
    expect(bridge.starts, 'the next agent started before the stopped turn ended').toBe(1);
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(keys()).toEqual([NEXT]);
  });

  it('is ended by Stop after the grace when its agent ignores the cancel', async () => {
    const view = await leaveOnItsCard(permissionRequest('/somewhere/else.md', 104));
    view.rerender(<App seat={NEXT} />);
    const stop = await screen.findByTestId('acp-folder-busy-stop');
    vi.useFakeTimers();
    fireEvent.click(stop);
    await act(() => vi.advanceTimersByTimeAsync(TURN_STOP_GRACE_MS - 1));
    expect(answerFor(104)).toEqual({ outcome: 'cancelled' });
    expect(bridge.stopped, 'the agent has its grace').toEqual([]);
    expect(bridge.starts, 'the next agent started before the stopped turn ended').toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    await settled();
    expect(bridge.stopped).not.toEqual([]);
    expect(keys()).toEqual([NEXT]);
    expect(screen.queryByTestId('acp-folder-busy')).toBeNull();
  });

  it('is let go by Stop when its card came outside any turn', async () => {
    const view = await leaveOnItsCard(permissionRequest('/somewhere/else.md', 105), { inTurn: false });
    view.rerender(<App seat={NEXT} />);
    fireEvent.click(await screen.findByTestId('acp-folder-busy-stop'));
    await waitFor(() => expect(answerFor(105)).toEqual({ outcome: 'selected', optionId: 'reject' }));
    await waitFor(() => expect(bridge.starts).toBe(2));
    expect(keys()).toEqual([NEXT]);
  });
});

describe('a conversation the keeper does not hold', () => {
  it('finishes the turn it is in when a kept one starts to wait, and only then gives way', async () => {
    keptPanels.seat(ASKED, { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', resumeLatest: false });
    const report = keptPanels.busyReporter(ASKED);
    report(true, false, false, vi.fn());
    keptPanels.leave(ASKED);
    await bootSession();
    await startUserTurn('Why is this area grey?');
    act(() => report(true, false, false, vi.fn(), true));
    expect(screen.queryByTestId('acp-folder-busy')).toBeNull();
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    expect(await screen.findByTestId('acp-folder-busy')).toHaveTextContent('folderWaiting');
  });
});
