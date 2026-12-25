import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { bridge, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { writeRule } from '@/tests/helpers/write-rule-stand-in';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import { keptPanels } from '../model/kept-panels';
import { AcpChatPanel } from './AcpChatPanel';
import { AcpChatPanelKeeper } from './AcpChatPanelKeeper';

/** The words of a person while the setting has the agent begin anew before it may take them. */

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: (await import('@/tests/helpers/write-rule-stand-in')).invokeWriteRule,
}));

const WORDS = 'Stage the notes.';
const count = (method: string) => bridge.sent.filter((message) => message.method === method).length;
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const panel = () => screen.getByTestId('acp-chat-panel');

async function starts(at: number, opening: 'session/new' | 'session/load') {
  await waitFor(() => expect(count('initialize')).toBe(at));
  await act(async () => replyTo('initialize', { protocolVersion: 1 }));
  await waitFor(() => expect(count('session/new') + count('session/load')).toBe(at));
  await act(async () => replyTo(opening, { sessionId: 's-1' }));
}

async function opened(keepKey?: string) {
  const panelOf = (at: { runtimeId?: string; vaultRoot?: string; isBoxElsewhere?: boolean }) => (
    <>
      <AcpChatPanelKeeper />
      <AcpChatPanel runtimeId="claude-acp" runtimeLabel="An agent" vaultRoot="/vault" resumeLatest={false} keepKey={keepKey} {...at} />
    </>
  );
  const view = render(panelOf({}));
  await starts(1, 'session/new');
  await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
  return { shows: (at: { runtimeId?: string; vaultRoot?: string; isBoxElsewhere?: boolean }) => view.rerender(panelOf(at)) };
}

/** Opens a past chat, the way to another one that stays open while an agent starts. */
async function openPast(sessionId: string) {
  fireEvent.click(await screen.findByTestId('acp-chat-history'));
  const rows = await screen.findAllByTestId('acp-chat-history-item');
  const row = rows.find((candidate) => candidate.dataset.sessionId === sessionId)!;
  fireEvent.click(row.querySelector('button') ?? row);
}

/** The other chat opens, and nothing of the person goes into it. */
async function opensWithout(words: string, at: number) {
  await waitFor(() => expect(count('initialize')).toBe(at));
  await act(async () => replyTo('initialize', { protocolVersion: 1 }));
  await waitFor(() => expect(bridge.sent.at(-1)?.method).toBe('session/load'));
  await act(async () => replyTo('session/load', {}));
  await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
  expect(count('session/prompt')).toBe(0);
  expect(userRows()).toEqual([]);
  expect(box().value).toBe(words);
  expect(screen.queryByTestId('acp-starting-held')).toBeNull();
}

/** The past chats that History lists, in the answer to the newest question for them. */
async function listed() {
  await waitFor(() => expect(count('session/list')).toBeGreaterThan(0));
  await act(async () => replyTo('session/list', { sessions: ['past', 'older'].map((sessionId) => ({ sessionId, cwd: '/vault', title: `Chat ${sessionId}`, updatedAt: '2026-12-01T00:00:00.000Z' })) }));
}

function press() {
  fireEvent.change(box(), { target: { value: WORDS } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
}

const userRows = () => [...document.querySelectorAll('[data-acp-entry="user"]')].map((row) => row.textContent);

beforeEach(() => writeRule.reset());
afterEach(async () => {
  await resetPanelHarness();
  keptPanels.reset();
});

describe.each([['alone', undefined], ['in a panel that is kept', 'library:/vault:claude-acp']])('a message sent while its agent must begin anew, %s', (_, keepKey) => {
  it('waits in sight and goes out once', async () => {
    writeAskBeforeEveryWrite(true);
    await opened(keepKey);
    writeRule.keptAllow = 'goes-unasked';
    press();
    await waitFor(() => expect(screen.getByTestId('acp-starting-held')).toHaveTextContent(WORDS));
    expect(screen.queryByTestId('acp-starting-take-back'), 'it is on its way').toBeNull();
    writeRule.keptAllow = 'none';
    await starts(2, 'session/new');
    await waitFor(() => expect(count('session/prompt')).toBe(1));
    expect(userRows()).toEqual([WORDS]);
    expect(box().value).toBe('');
    expect(screen.queryByTestId('acp-starting-held')).toBeNull();
    await act(async () => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    expect(count('session/prompt')).toBe(1);
  });

  it.each([
    ['the person is signed out', 'sign-in-needed', () => { bridge.refuseStart = 'sign-in-needed'; }],
    ['the agent does not end', 'failed to end 7', () => {
      bridge.stopping = Promise.reject(new Error('failed to end 7'));
      // Refused before the panel waits for it, which no one would have handled until then.
      void Promise.allSettled([bridge.stopping]);
    }],
  ])('returns to the box where %s', async (_why, _error, breaks) => {
    writeAskBeforeEveryWrite(true);
    await opened(keepKey);
    writeRule.keptAllow = 'goes-unasked';
    breaks();
    press();
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'error'));
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(count('session/prompt')).toBe(0);
    expect(userRows()).toEqual([]);
    bridge.stopping = null;
  });

  it('returns to the box where nobody can say what the new one would do either', async () => {
    writeAskBeforeEveryWrite(true);
    await opened(keepKey);
    writeRule.keptAllow = null;
    press();
    await starts(2, 'session/new');
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(screen.getByTestId('acp-chat-error')).toHaveTextContent('trouble.keptAllows.title');
    expect(count('session/prompt')).toBe(0);
    expect(bridge.starts, 'it began again and again').toBe(2);
  });

  it('returns to the box where the setting itself ends the agent under it and none can start', async () => {
    await opened(keepKey);
    writeRule.keptAllow = 'goes-unasked';
    bridge.refuseStart = 'sign-in-needed';
    act(() => {
      writeAskBeforeEveryWrite(true);
      press();
    });
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'error'));
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(count('session/prompt')).toBe(0);
    expect(userRows()).toEqual([]);
  });

  it('returns to the box, and never goes into another chat that the person opens meanwhile', async () => {
    writeAskBeforeEveryWrite(true);
    await opened(keepKey);
    await listed();
    writeRule.keptAllow = 'goes-unasked';
    press();
    await waitFor(() => expect(count('initialize')).toBe(2));
    writeRule.keptAllow = 'none';
    await openPast('past');
    await waitFor(() => expect(box().value).toBe(WORDS));
    await opensWithout(WORDS, 3);
  });

  it('returns to the box, and never goes into another chat, while any chat opens', async () => {
    await opened(keepKey);
    await listed();
    await openPast('past');
    await waitFor(() => expect(count('initialize')).toBe(2));
    press();
    await waitFor(() => expect(screen.getByTestId('acp-starting-held')).toHaveTextContent(WORDS));
    await openPast('older');
    await waitFor(() => expect(box().value).toBe(WORDS));
    await opensWithout(WORDS, 3);
  });

  it('goes out once where the setting itself ends the agent under it', async () => {
    await opened(keepKey);
    writeRule.keptAllow = 'goes-unasked';
    act(() => {
      writeAskBeforeEveryWrite(true);
      press();
    });
    await waitFor(() => expect(bridge.starts).toBe(2));
    writeRule.keptAllow = 'none';
    await starts(2, 'session/new');
    await waitFor(() => expect(count('session/prompt')).toBe(1));
    expect(userRows()).toEqual([WORDS]);
    expect(box().value).toBe('');
  });
});

it.each([['another agent', { runtimeId: 'codex-acp' }], ['another folder', { vaultRoot: '/other' }]])('a message on its way returns to the box when the panel shows %s', async (_to, other) => {
  writeAskBeforeEveryWrite(true);
  const { shows } = await opened();
  writeRule.keptAllow = 'goes-unasked';
  press();
  await waitFor(() => expect(count('initialize')).toBe(2));
  writeRule.keptAllow = 'none';
  shows(other);
  await waitFor(() => expect(box().value).toBe(WORDS));
  await act(async () => replyTo('initialize', { protocolVersion: 1 }));
  await waitFor(() => expect(bridge.sent.at(-1)?.method).toBe('session/new'));
  await act(async () => replyTo('session/new', { sessionId: 's-2' }));
  await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
  expect(count('session/prompt')).toBe(0);
  expect(box().value).toBe(WORDS);
});

describe('a message that returns as its screen closes', () => {
  const KEY = 'library:/vault:claude-acp';

  /** A screen that closes by itself, as another press or a change of address closes it. */
  async function openedScreen() {
    let close = () => {};
    let reopen = () => {};
    function Closing() {
      const [isOpen, setIsOpen] = useState(true);
      useEffect(() => {
        close = () => setIsOpen(false);
        reopen = () => setIsOpen(true);
      }, []);
      return isOpen ? <AcpChatPanel runtimeId="claude-acp" runtimeLabel="An agent" vaultRoot="/vault" resumeLatest={false} keepKey={KEY} /> : null;
    }
    render(<><AcpChatPanelKeeper /><Closing /></>);
    await starts(1, 'session/new');
    await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'ready'));
    return { close: () => close(), reopen: () => act(() => reopen()) };
  }

  it('is in the box when the screen opens again', async () => {
    writeAskBeforeEveryWrite(true);
    const { close, reopen } = await openedScreen();
    writeRule.keptAllow = 'goes-unasked';
    bridge.refuseStart = 'sign-in-needed';
    // The words come back in the same drawing in which the screen goes.
    const stopHearing = keptPanels.subscribe(() => {
      if (keptPanels.read().some(({ handed }) => handed.length > 0)) close();
    });
    press();
    await waitFor(() => expect(screen.queryByTestId('acp-chat-panel')).toBeNull());
    stopHearing();
    bridge.refuseStart = null;
    writeRule.keptAllow = 'none';
    reopen();
    await waitFor(() => expect(box().value).toBe(WORDS));
    expect(count('session/prompt')).toBe(0);
  });
});

it('a message that returns while another chat of the dock has the box is there once the box is back', async () => {
  writeAskBeforeEveryWrite(true);
  const { shows } = await opened('library:/vault:claude-acp');
  writeRule.keptAllow = 'goes-unasked';
  bridge.refuseStart = 'sign-in-needed';
  press();
  shows({ isBoxElsewhere: true });
  await waitFor(() => expect(panel()).toHaveAttribute('data-acp-status', 'error'));
  shows({ isBoxElsewhere: false });
  await waitFor(() => expect(box().value).toBe(WORDS));
});
