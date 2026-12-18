import { expectCoverage, openMixed, prepareSummary, press, readDescriptions, showMixed } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const pullRow = () => screen.getByRole('button', { name: /Keep map navigation readable\s*PR #2925/ });

describe('Changes page saved PR descriptions', () => {
  it('reopens saved originals after a reload without network and keeps versions after a failed refresh', async () => {
    const page = await openMixed();
    await prepareSummary();
    press(within(screen.getByRole('dialog', { name: 'Summarize this period' })).getByRole('button', { name: 'Cancel' }));
    await page.reload();
    await showMixed();
    await expectCoverage('Opened 1 saved PR description. GitHub has not been checked for newer versions.');
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    press(screen.getByTestId('briefing-originals'));
    await waitFor(() => expect(pullRow()).toHaveTextContent('Saved PR description'));
    press(pullRow());
    const original = await screen.findByTestId('briefing-original');
    expect(original).toHaveTextContent('53 ms and 57 ms');
    expect(original).not.toHaveTextContent('2026-10-25T01:00:00Z');
    expect(original).toHaveTextContent('2026');
    press(within(original).getAllByRole('button', { name: 'Back to commits and PRs' })[0]);
    await waitFor(() => expect(pullRow()).toHaveFocus());
    page.setMode('pr-rate-limited');
    await readDescriptions();
    await expectCoverage('1 PR description read');
    expect(pullRow()).toHaveTextContent('Saved PR description');
    await page.reload();
    await showMixed();
    await expectCoverage('Opened 1 saved PR description');
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
  });

  it('opens settings by keyboard and returns focus without clearing copies', async () => {
    const page = await openMixed();
    const trigger = screen.getByTestId('briefing-settings');
    press(trigger);
    const dialog = await screen.findByTestId('briefing-settings-dialog');
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Close settings' })).toHaveFocus());
    const name = dialog.getAttribute('aria-label')!;
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name })).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(page.bridge.calls('git_briefing_clear_saved_pulls')).toHaveLength(0);
  });

  it('returns to a visible original when saved PRs arrive and keeps both lookup gaps', async () => {
    let releaseSaved: (() => void) | null = null;
    await openMixed({
      wrap: (invoke) => async (command, args) => {
        if (command === 'git_briefing_saved_pull_descriptions') return new Promise(resolve => {
          releaseSaved = () => resolve({ status: 'ready', omitted: 0, ignored: 0, pulls: {
            status: 'partial', repository: 'owner/repo', unchecked: 1, uncheckedCommits: ['d'.repeat(40)], unlinked: 1,
            descriptions: [{ number: 42, title: 'Saved original', body: 'Recorded text', digest: 'e'.repeat(64), integration: 'c'.repeat(40), updatedAt: '2026-10-25T00:00:00Z', fetchedAt: '2026-10-25T01:00:00Z', copyKind: 'saved' }],
          } });
        });
        const result = await invoke(command, args);
        if (command !== 'git_change_briefing' && command !== 'git_source_briefing') return result;
        const data = result as { commits: unknown[] };
        return { ...data, commits: [...data.commits, ...Array.from({ length: 4 }, (_, index) => ({ hash: String(index + 1).repeat(40), subject: `Extra recorded commit ${index + 1}`, message: `Extra recorded commit ${index + 1}`, committedAt: '2026-10-25T00:00:00Z', paths: [] }))] };
      },
    });
    const row = within(await screen.findByTestId('briefing-recent-originals')).getByRole('button', { name: /Extra recorded commit 3/ });
    await waitFor(() => expect(releaseSaved).not.toBeNull());
    press(row);
    releaseSaved!();
    await screen.findByText('Saved PRs · not checked against GitHub');
    press(within(screen.getByTestId('briefing-original')).getAllByRole('button', { name: 'Back to summary' })[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /Extra recorded commit 3/ })).toHaveFocus());
    expect(screen.getByText('PR lookup did not finish')).toBeVisible();
    expect(screen.getByText(/This PR could not be matched to the selected commits\./)).toBeVisible();
  });

  it('shows an incomplete lookup and an unlinked PR gap together for a fresh lookup', async () => {
    await openMixed({
      wrap: (invoke) => async (command, args) => command === 'git_briefing_pull_descriptions'
        ? { status: 'partial', repository: 'owner/repo', unchecked: 1, uncheckedCommits: ['d'.repeat(40)], unlinked: 1, descriptions: [] }
        : invoke(command, args),
    });
    press(await screen.findByRole('button', { name: 'Read GitHub PR descriptions' }));
    expect(await screen.findByText('PR lookup did not finish')).toBeVisible();
    expect(screen.getByText(/This PR could not be matched to the selected commits\./)).toBeVisible();
  });
});
