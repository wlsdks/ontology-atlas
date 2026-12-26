import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { IS_CLAUDE_IN_TERMINAL } from '@/shared/config/agent/claude-in-terminal';
import type { LibraryOptions } from '@/tests/helpers/library-page-harness';

/** Presses the band's Write and waits for the agent to hold the brief. */
async function startWriting(options: LibraryOptions = {}) {
  // The browser walk's window: wide enough that the open dock stands beside the page, which leaves
  // the reader too narrow for the index column beside it.
  const page = await openLibrary({ width: 1280, readerWidth: 400, ...options });
  press(await screen.findByTestId('library-progress-continue'));
  await screen.findByTestId('library-agent-dock');
  await screen.findByTestId('acp-chat-panel');
  await prompted(page.bridge);
  return page;
}

const current = () => screen.getByTestId('library-work-current');
const row = () => document.querySelector<HTMLElement>('[data-testid="library-writing-row"][data-path="sources/architecture.docx"]');
const rowIs = (state: string) => waitFor(() => expect(row()).toHaveAttribute('data-state', state));

async function recent() {
  press(screen.getByTestId('library-work-history-toggle'));
  const list = await screen.findByTestId('library-work-recent');
  const text = list.textContent ?? '';
  press(screen.getByTestId('library-work-history-toggle'));
  return text;
}

describe('Library live work activity', () => {
  it('turns the source being read into its page where it stands, and keeps the write in the history after', async () => {
    const page = await startWriting();
    page.bridge.agent.read();
    await waitFor(() => expect(screen.getByTestId('acp-chat-tool-target')).toHaveTextContent('sources/architecture.docx'));
    await rowIs('reading');
    const order = () => screen.getAllByTestId('library-writing-row').map((element) => element.dataset.path);
    const before = order();

    page.bridge.agent.wait();
    await screen.findByTestId('acp-permission-card');
    await rowIs('asking');
    // The list is the pane, not a modal over it, so the card is reachable where it stands.
    press(screen.getByTestId('acp-permission-allow'));
    await waitFor(() => expect(page.bridge.agent.phase).toBe('approved'));
    page.bridge.agent.write();
    await rowIs('page');
    expect(row()).toHaveTextContent('Architecture evidence');
    expect(order()).toEqual(before);

    page.bridge.agent.finish();
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    press(screen.getByRole('button', { name: 'Close conversation' }));
    // Opening the page puts the list away; the home is the overview again, with the write in its history.
    press(within(row()!).getByRole('button'));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await screen.findByTestId('library-question-desk');
    press(screen.queryByTestId('library-place-sources') ?? screen.getByTestId('library-open-sources'));
    await screen.findByTestId('library-progress');
    expect(screen.queryByTestId('library-writing')).toBeNull();
    expect(await recent()).toContain('Wiki page changed');
  });

  it('keeps the list while the reader shows a source, whose row alone says the agent is at it', async () => {
    const page = await startWriting({ readerWidth: undefined });
    page.bridge.agent.read();
    await rowIs('reading');
    press(within(screen.getByTestId('library-source-list')).getAllByRole('button')[0]!);
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source'));
    expect(within(screen.getByTestId('library-source-list')).getAllByTestId('library-source-running-running')).toHaveLength(1);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await rowIs('reading');
  });

  it('says on the Conversation door that a turn behind the shut dock waits for approval', async () => {
    const page = await startWriting();
    page.bridge.agent.read();
    page.bridge.agent.wait();
    await screen.findByTestId('acp-permission-card');
    press(screen.getByRole('button', { name: 'Close conversation' }));
    await waitFor(() => expect(screen.getByTestId('library-open-conversation')).toHaveAccessibleName(/Waiting for approval/));
  });

  it('never turns a rejected write to an unknown target into a saved-file receipt', async () => {
    const page = await startWriting({ scenario: 'failed-unknown-target' });
    page.bridge.agent.read();
    page.bridge.agent.wait();
    await screen.findByTestId('acp-permission-card');
    await waitFor(() => expect(screen.getByTestId('library-writing-title')).toHaveTextContent('Waiting for your OK'));
    press(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(page.bridge.agent.phase).toBe('rejected'));
    page.bridge.agent.finish();
    await waitFor(() => expect(screen.getByTestId('library-writing-title')).toHaveTextContent(IS_CLAUDE_IN_TERMINAL ? 'No wiki page was written' : 'Cut off before the first page'));
    await rowIs('unwritten');
    press(screen.getByRole('button', { name: 'Close conversation' }));
    press(screen.queryByTestId('library-place-wiki') ?? screen.getByTestId('library-sources-back'));
    press(screen.queryByTestId('library-place-sources') ?? await screen.findByTestId('library-open-sources'));
    // A refusal is the person's own answer: over the talk the turn goes on after it and ends whole.
    if (!IS_CLAUDE_IN_TERMINAL) await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'error'));
    expect(page.bridge.writes.map(({ path }) => path).filter((path) => path !== 'wiki/_log.md')).toEqual([]);
    expect(page.bridge.text('wiki/_log.md') ?? '').not.toContain('(new)');
    expect(await recent()).not.toContain('Wiki page changed');
    expect(current()).toHaveAttribute('data-work-phase', 'complete');
  });
});
