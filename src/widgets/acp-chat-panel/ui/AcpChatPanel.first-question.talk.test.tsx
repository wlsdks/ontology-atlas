/** Claude Code asks in its terminal whether the folder is trusted, before any word of it reaches the panel. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { box, newClaude, openPanel, press, resetPanel, stands, userRows } from '@/tests/helpers/panel-over-talk';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));

const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const footer = () => screen.getByTestId('acp-chat-footer');
const WORDS = 'Tidy the notes.';

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(async () => {
  vi.useRealTimers();
  await resetPanel();
});

async function asked() {
  const claude = newClaude({ asksToTrust: true });
  await openPanel({}, claude);
  press(WORDS);
  await later(50);
  await act(async () => claude.talk.tell({ kind: 'asks-first', asks: 'trusts-the-folder' }));
  expect(screen.getByTestId('acp-chat-terminal')).toHaveTextContent('talk.terminal.trusts');
  return claude;
}

describe('the first question in the terminal', () => {
  it('has the panel wait for the person, with no clock and no word of a silent agent', async () => {
    const claude = await asked();
    await later(9 * 60_000);
    expect(footer()).toHaveTextContent('status.asked');
    expect(screen.queryByTestId('acp-turn-elapsed')).toBeNull();
    expect(screen.queryByText(/turnSilent/)).toBeNull();
    await act(async () => { claude.talk.tell({ kind: 'asks-first', asks: null }); claude.trusted(); });
    await later(2_000);
    expect(footer()).toHaveTextContent('status.thinking');
    expect(screen.getByTestId('acp-turn-elapsed'), 'the wait for the person was no work').toHaveTextContent('"seconds":2');
  });

  it('takes no wait for a later question there for a silent agent either', async () => {
    const claude = await asked();
    await act(async () => claude.trusted());
    await act(async () => claude.talk.tell({ kind: 'stands', stands: 'asks-elsewhere' }));
    await later(9 * 60_000);
    expect(footer()).toHaveTextContent('status.asked');
    expect(screen.queryByText(/turnSilent/)).toBeNull();
  });

  it('shows the terminal of a program that says nothing, and goes on counting, as nobody is known to be waited for', async () => {
    await openPanel({}, newClaude({ asksToTrust: true }));
    press(WORDS);
    await later(50);
    await later(10_000);
    expect(screen.getByTestId('acp-chat-terminal')).toHaveTextContent('talk.terminal.unheard');
    expect(footer()).toHaveTextContent('status.thinking');
    expect(screen.getByTestId('acp-turn-elapsed')).toBeInTheDocument();
  });

  it('ends the program at Stop and has the words back in the box, to be sent again', async () => {
    const claude = await asked();
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await later(100);
    await stands('ready');
    expect(claude.talk.did.stopped, 'no key goes to its question').toEqual([]);
    expect(claude.talk.did.ended).toHaveLength(1);
    expect(box()).toHaveValue(WORDS);
    expect(userRows()).toEqual([]);
    expect(screen.queryByTestId('acp-chat-error')).toBeNull();
    expect(screen.queryByTestId('acp-chat-terminal')).toBeNull();
    press();
    await later(10_000);
    expect(claude.talk.did.opened.map(({ message, conversation }) => [message, conversation.kind])).toEqual([[WORDS, 'new'], [WORDS, 'new']]);
  });

  it('still stops by Escape once Claude Code has begun', async () => {
    const claude = await asked();
    await act(async () => claude.trusted());
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await later(100);
    await stands('ready');
    expect(claude.talk.did.stopped).toHaveLength(1);
    expect(claude.talk.did.ended).toEqual([]);
    expect(userRows()).toHaveLength(1);
  });
});
