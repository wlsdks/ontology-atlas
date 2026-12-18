import { openChanges, openOriginals, press, refresh } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

async function openBriefing(mode?: string) {
  const page = await openChanges();
  if (mode) page.setMode(mode);
  await openOriginals();
  await screen.findByRole('button', { name: 'Read GitHub PRs' });
  return page;
}

const readPulls = async () => press(await screen.findByRole('button', { name: 'Read GitHub PRs' }));

describe('Changes page pull requests', () => {
  it('keeps scope help and search usable in the PR list toolbar', async () => {
    await openBriefing('inventory-large');
    expect(screen.getByText('Updated in this period · open and closed PRs')).toBeInTheDocument();
    await readPulls();
    const scope = await screen.findByRole('button', { name: 'Read scope' });
    fireEvent.focus(scope);
    scope.focus();
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent('PRs updated in the selected local dates'));
    fireEvent.keyDown(scope, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.change(screen.getByRole('textbox', { name: 'Find loaded PRs by title or number' }), { target: { value: 'Change request 42' } });
    const match = screen.getByRole('button', { name: /Change request 42/ });
    press(match);
    press(await screen.findByRole('button', { name: 'Back to PRs' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Change request 42/ })).toHaveFocus());
  });

  it('opens period files from a PR and returns to the same original', async () => {
    await openBriefing();
    await readPulls();
    press(await screen.findByRole('button', { name: /Make checkout confirmation clear/ }));
    press(await screen.findByRole('button', { name: 'View every file touched in this period' }));
    expect(await screen.findByRole('heading', { name: 'Show code changes for the whole period' })).toBeVisible();
    expect(screen.getByText('These are files touched in the selected period, not a verified list of files changed by this PR.')).toBeVisible();
    press(screen.getByRole('button', { name: /service\.ts/ }));
    expect(await screen.findByText(/Compares .*not a single PR or commit/)).toBeVisible();
    press(screen.getByRole('button', { name: 'Back to PR' }));
    expect(await screen.findByRole('heading', { name: 'Make checkout confirmation clear' })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'View every file touched in this period' })).toHaveFocus());
  });

  it('opens only a commit’s recorded paths and returns to that commit', async () => {
    await openBriefing();
    press(screen.getByRole('radio', { name: 'Commits' }));
    press(await screen.findByRole('button', { name: /revert previous rule/ }));
    press(await screen.findByRole('button', { name: 'View files touched by this commit' }));
    expect(await screen.findByRole('heading', { name: 'Files: this commit · Comparison: whole selected period' })).toBeVisible();
    const list = screen.getByTestId('briefing-file-list');
    expect(list).toHaveTextContent('service.ts');
    expect(list).not.toHaveTextContent('unmapped.ts');
    press(screen.getByRole('button', { name: /service\.ts/ }));
    expect(await screen.findByText(/Compares .*not a single PR or commit/)).toBeVisible();
    press(screen.getByRole('button', { name: 'Back to commit' }));
    expect(await screen.findByRole('heading', { name: 'revert previous rule' })).toBeVisible();
    await waitFor(() => expect(screen.getByRole('button', { name: 'View files touched by this commit' })).toHaveFocus());
  });

  it('separates public PRs, commit originals and period files, reading PRs only on a press', async () => {
    const page = await openBriefing();
    expect(page.bridge.calls('git_briefing_public_inventory')).toHaveLength(0);
    await readPulls();
    expect(await screen.findByRole('button', { name: /Make checkout confirmation clear/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Prepare prompt' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Select PR/ })).toBeNull();
    press(screen.getByRole('button', { name: /Make checkout confirmation clear/ }));
    expect(await screen.findByText('Author original for PR 17.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Keep the order timeline readable/ })).toBeNull();
    press(screen.getByRole('radio', { name: 'Commits' }));
    expect(screen.getByText('Author original for PR 17.')).not.toBeVisible();
    press(screen.getByRole('button', { name: /author claim: changed checkout/ }));
    expect(await screen.findByText(/Why: keep the return action visible/)).toBeVisible();
    press(screen.getByRole('radio', { name: 'Files' }));
    expect(await screen.findByTestId('briefing-ready')).toBeVisible();
    expect(screen.getByText(/Why: keep the return action visible/)).not.toBeVisible();
    press(screen.getByTestId('briefing-group-capabilities/checkout'));
    press(screen.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts' }));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
  });

  it('keeps the earlier mixed briefing separately reachable when returning', async () => {
    await openBriefing();
    press(screen.getByTestId('briefing-mixed'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Commits and PRs together' })).toHaveFocus());
    expect(screen.getByText('Commit messages and PR descriptions matched to them. This is not the full PR list.')).toBeVisible();
    press(await screen.findByRole('button', { name: 'Read GitHub PR descriptions' }));
    press(screen.getByTestId('briefing-originals'));
    expect(await screen.findByRole('button', { name: /Keep map navigation readable/ })).toBeVisible();
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    await waitFor(() => expect(screen.getByTestId('briefing-mixed')).toHaveFocus());
    expect(screen.getByRole('button', { name: 'Read GitHub PRs' })).toBeVisible();
    press(screen.getByRole('radio', { name: 'Commits' }));
    expect(screen.getByRole('button', { name: /author claim: changed checkout/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Keep map navigation readable/ })).toBeNull();
    press(screen.getByTestId('briefing-mixed'));
    expect(screen.getByRole('button', { name: /Keep map navigation readable/ })).toBeVisible();
  });

  it('reads public PRs even when the selected period has no commits', async () => {
    const page = await openBriefing();
    page.setMode('empty');
    refresh();
    await waitFor(() => expect(screen.queryByTestId('briefing-mixed')).toBeNull());
    await readPulls();
    expect(await screen.findByRole('button', { name: /Make checkout confirmation clear/ })).toBeVisible();
    expect(screen.getByRole('button', { name: /Keep the order timeline readable/ })).toBeVisible();
    expect(screen.queryByTestId('briefing-status')).toBeNull();
  });

  it('finds a late PR in a long list and returns to the filtered row', async () => {
    await openBriefing('inventory-large');
    await readPulls();
    const search = await screen.findByRole('textbox', { name: 'Find loaded PRs by title or number' });
    fireEvent.change(search, { target: { value: '#60' } });
    press(screen.getByRole('button', { name: /Change request 60/ }));
    expect(await screen.findByText('Author original for PR 60.')).toBeVisible();
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    expect(screen.getByRole('textbox', { name: 'Find loaded PRs by title or number' })).toHaveValue('#60');
    await waitFor(() => expect(screen.getByRole('button', { name: /Change request 60/ })).toHaveFocus());
  });
});
