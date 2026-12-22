import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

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

async function recent() {
  press(screen.getByTestId('library-work-history-toggle'));
  const list = await screen.findByTestId('library-work-recent');
  const text = list.textContent ?? '';
  press(screen.getByTestId('library-work-history-toggle'));
  return text;
}

describe('Library live work activity', () => {
  it('shows a real read, the permission wait and the observed page write, and opens the page from its history row', async () => {
    const page = await startWriting();
    const overview = screen.getByTestId('sources-overview');
    page.bridge.agent.read();
    await waitFor(() => expect(screen.getByTestId('acp-chat-tool-target')).toHaveTextContent('sources/architecture.docx'));
    await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'read'));

    // A file the panel names opens in the overview's place.
    press(within(overview).getAllByTestId('sources-panel-file')[0]!);
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source'));
    expect(screen.queryByTestId('sources-overview')).toBeNull();
    // With the dock open at this width the index folds, so the header holds the places.
    expect(screen.getByTestId('library-index')).toHaveAttribute('data-index-folded', 'true');
    expect(screen.getByTestId('library-place-sources')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('library-place-wiki')).toHaveAttribute('aria-checked', 'false');
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await screen.findByTestId('sources-overview');

    page.bridge.agent.wait();
    await screen.findByTestId('acp-permission-card');
    await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'waiting'));
    expect(current()).toHaveAttribute('data-work-phase', 'active');
    // The overview is the pane, not a modal over it, so the card is reachable where it stands.
    press(screen.getByTestId('acp-permission-allow'));
    await waitFor(() => expect(page.bridge.agent.phase).toBe('approved'));
    page.bridge.agent.write();
    await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'write'));
    expect(await recent()).toContain('Wiki page changed');
    expect(within(current()).getByRole('status')).toHaveTextContent('Wiki page changed');
    const target = screen.getByTestId('library-work-target');
    expect(target).toHaveTextContent('Architecture evidence');
    expect(target).toHaveAccessibleDescription('wiki/architecture');
    expect(current()).toHaveAttribute('data-work-phase', 'complete');

    page.bridge.agent.finish();
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    press(screen.getByRole('button', { name: 'Close conversation' }));
    press(screen.getByTestId('library-work-history-toggle'));
    const row = await screen.findByRole('button', { name: 'Wiki page changed · Architecture evidence' });
    row.focus();
    fireEvent.click(row);
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
    expect(screen.getAllByTestId('library-open-conversation')).toHaveLength(1);
    expect(screen.getAllByTestId('library-questions-open')).toHaveLength(1);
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
    await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'waiting'));
    press(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(page.bridge.agent.phase).toBe('rejected'));
    page.bridge.agent.finish();
    await waitFor(() => expect(current()).toHaveAttribute('data-work-kind', 'error'));
    expect(page.bridge.writes).toEqual([]);
    expect(await recent()).not.toContain('Wiki page changed');
    expect(current()).toHaveAttribute('data-work-phase', 'complete');
  });
});
