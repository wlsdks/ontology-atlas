/** What a `/` in the box offers over the talk, where Claude Code tells nobody which commands it has. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';

import { AgentTalkPanel } from './AgentTalkPanel';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));
afterEach(resetPanel);

const type = (value: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const notice = () => screen.queryByTestId('talk-commands-in-terminal');

it('says that the commands stand in the terminal, and opens it once there is one', async () => {
  const claude = newClaude();
  render(<AgentTalkPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[]} resumeLatest={false} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  type('Look at a/b');
  expect(notice()).toBeNull();
  type('/');
  expect(notice()).toHaveTextContent('talk.commands.later');
  expect(within(notice()!).queryByRole('button')).toBeNull();
  type('Run the checks.');
  fireEvent.click(screen.getByTestId('talk-send'));
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  await inTalk(() => claude.finish());
  type('/mo');
  expect(notice()).toHaveTextContent('talk.commands.open');
  fireEvent.click(within(notice()!).getByRole('button'));
  expect(await screen.findByTestId('standin-terminal')).toBeInTheDocument();
  expect(claude.talk.did.sent, 'nothing is typed for the person').toEqual([]);
});
