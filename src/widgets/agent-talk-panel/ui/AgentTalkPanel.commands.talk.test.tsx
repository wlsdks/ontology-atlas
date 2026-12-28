/** What a `/` in the box offers over the talk, where Claude Code tells nobody which commands it has. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';

import { AgentTalkPanel } from './AgentTalkPanel';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));
afterEach(resetPanel);

const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const notice = () => screen.queryByTestId('talk-commands-in-terminal');

it('says where the answer to a command shows, and opens that place once there is one', async () => {
  const claude = newClaude();
  render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[]} resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  type('Look at a/b');
  expect(notice()).toBeNull();
  type('/mo');
  expect(notice()).toHaveTextContent('talk.commands');
  expect(within(notice()!).queryByRole('button')).toBeNull();
  type('Run the checks.');
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  await inTalk(() => claude.finish());
  type('/mo');
  expect(notice()).toHaveTextContent('talk.commands');
  fireEvent.click(within(notice()!).getByRole('button'));
  expect(await screen.findByTestId('standin-terminal')).toBeInTheDocument();
  expect(claude.talk.did.sent, 'nothing is typed for the person').toEqual([]);
});

it('shows the terminal at each command, and goes back to an open box', async () => {
  const claude = newClaude();
  render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[]} resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  type('Run the checks.');
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  await inTalk(() => claude.finish());
  for (const at of [0, 1]) {
    claude.talk.next.send = { kind: 'command-entered' };
    type('/model');
    fireEvent.click(screen.getByTestId('talk-send'));
    await waitFor(() => expect(claude.talk.did.sent).toHaveLength(at + 1));
    const { id } = claude.talk.did.sent[at]!;
    await inTalk(() => claude.talk.tell({ kind: 'sending', message: { id, text: '/model', state: { kind: 'command-entered' } } }));
    expect(await screen.findByTestId('talk-terminal')).toHaveTextContent('talk.terminal.command');
    fireEvent.click(screen.getByTestId('talk-terminal-back'));
    expect(screen.queryByTestId('talk-terminal')).toBeNull();
    expect(screen.queryByTestId('talk-needs-terminal')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('');
  }
});

it('gives the box the keyboard back when the terminal of a command goes by itself', async () => {
  const claude = newClaude();
  render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[]} resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  type('Run the checks.');
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  await inTalk(() => claude.finish());
  claude.talk.next.send = { kind: 'command-entered' };
  type('/review');
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.talk.did.sent).toHaveLength(1));
  const { id } = claude.talk.did.sent[0]!;
  await inTalk(() => claude.talk.tell({ kind: 'sending', message: { id, text: '/review', state: { kind: 'command-entered' } } }));
  await screen.findByTestId('talk-terminal');
  act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await inTalk(() => claude.talk.tell({ kind: 'sending', message: null }));
  await waitFor(() => expect(screen.queryByTestId('talk-terminal')).toBeNull());
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
});
