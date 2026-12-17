import { openMixed, prepareSummary, press, readDescriptions, refresh } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const pullEntry = () => screen.getByRole('button', { name: /Keep map navigation readable\s*PR #2925/ });
const original = () => screen.getByTestId('briefing-original');

describe('Changes page reading modes', () => {
  it('keeps reading modes exclusive and loads further originals into keyboard focus', async () => {
    const page = await openMixed();
    page.setMode('source-pages');
    refresh();
    const summary = await screen.findByTestId('briefing-summary-mode');
    summary.focus();
    fireEvent.keyDown(summary, { key: 'ArrowRight' });
    const sources = await screen.findByTestId('briefing-sources');
    await waitFor(() => expect(sources).toBeVisible());
    const hidden = (testId: string) => { const element = screen.queryByTestId(testId); if (element) expect(element).not.toBeVisible(); };
    hidden('briefing-summary');
    hidden('briefing-ready');
    press(await within(sources).findByRole('button', { name: /^Show \d+ more$/ }));
    const rows = () => screen.getByTestId('briefing-sources').querySelectorAll<HTMLElement>('[data-control="row"]');
    await waitFor(() => expect(rows()[40]).toHaveFocus());
    press(rows()[44]);
    await waitFor(() => expect(original()).toHaveFocus());
    press(within(original()).getAllByRole('button', { name: 'Back to commits and PRs' })[0]);
    await waitFor(() => expect(rows()[44]).toHaveFocus());
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    press(screen.getByTestId('briefing-source-browser'));
    expect(screen.getByTestId('briefing-sources')).not.toBeVisible();
    expect(await screen.findByTestId('briefing-ready')).toBeVisible();
    press(screen.getByTestId('briefing-mixed'));
    press(await screen.findByTestId('briefing-originals'));
    expect(screen.getByTestId('briefing-sources')).toBeVisible();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
  });

  it('returns from an original to its source-list entry before an explanation exists', async () => {
    const page = await openMixed();
    await readDescriptions();
    press(screen.getByTestId('briefing-originals'));
    press(await waitFor(pullEntry));
    await waitFor(() => expect(original()).toHaveFocus());
    expect(screen.queryByTestId('briefing-theme')).toBeNull();
    const back = () => within(original()).getAllByRole('button', { name: 'Back to commits and PRs' });
    expect(back()).toHaveLength(2);
    press(back()[0]);
    await waitFor(() => expect(pullEntry()).toHaveFocus());
    expect(screen.queryByTestId('briefing-original')).toBeNull();
    press(pullEntry());
    await waitFor(() => expect(original()).toHaveFocus());
    press(back()[1]);
    await waitFor(() => expect(pullEntry()).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(1);
  });

  it('offers explicit PR reading, previews sources and opens exact originals from citations', async () => {
    const page = await openMixed();
    expect(screen.queryByTestId('briefing-overview')).toBeNull();
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
    const plan = await prepareSummary();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    press(within(plan).getByRole('button', { name: 'Preview what will be sent' }));
    press(within(plan).getByRole('button', { name: 'Keep map navigation readable' }));
    expect(plan).toHaveTextContent('53 ms and 57 ms');
    press(within(plan).getByRole('button', { name: 'Create period summary' }));
    await waitFor(() => expect(screen.getByTestId('briefing-theme')).toHaveTextContent('53 ms and 57 ms against a 50 ms bar'));
    await waitFor(() => expect(document.querySelector('#git-briefing-title')).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
    await page.leaveAndReturn();
    expect(await screen.findByTestId('briefing-theme')).toBeVisible();
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(1);
    const citation = () => within(screen.getByTestId('briefing-theme')).getAllByRole('button', { name: 'Read source Keep map navigation readable' })[0];
    press(citation());
    await waitFor(() => expect(original()).toHaveFocus());
    expect(original()).toHaveTextContent('Checks: 131 author-reported tests passed.');
    press(within(original()).getAllByRole('button', { name: 'Back to summary' })[0]);
    await waitFor(() => expect(citation()).toHaveFocus());
    press(citation());
    press(within(await screen.findByTestId('briefing-original')).getByRole('button', { name: 'Show code changes for the whole period' }));
    expect(screen.getByTestId('briefing-source-browser')).toHaveAttribute('aria-checked', 'true');
    press(await screen.findByTestId('briefing-group-capabilities/checkout'));
    press(screen.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts' }));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
  });

  it('keeps the original reader in focus when a waiting explanation finishes', async () => {
    const page = await openMixed();
    const plan = await prepareSummary();
    page.bridge.probe.hold = true;
    press(within(plan).getByRole('button', { name: 'Create period summary' }));
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1));
    press(screen.getByTestId('briefing-originals'));
    press(await waitFor(pullEntry));
    await waitFor(() => expect(original()).toHaveFocus());
    page.bridge.probe.release();
    await waitFor(() => expect(screen.getAllByTestId('briefing-theme')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(original()).toHaveFocus();
    press(within(original()).getAllByRole('button', { name: 'Back to commits and PRs' })[0]);
    await waitFor(() => expect(pullEntry()).toHaveFocus());
  });

  it('does not apply old-run citation badges to new originals with reused positional IDs', async () => {
    const page = await openMixed();
    press(screen.getByRole('button', { name: 'Summarize commit messages only' }));
    press(await screen.findByRole('button', { name: 'Create period summary' }));
    await screen.findByTestId('briefing-theme');
    page.setMode('fresh-period');
    press(screen.getByRole('button', { name: 'Previous period' }));
    await waitFor(() => expect(document.querySelector('#git-briefing-title')).toHaveTextContent('Summary from the previous run'));
    press(screen.getByTestId('briefing-originals'));
    const fresh = await screen.findByRole('button', { name: /^New period work/ });
    expect(fresh).toHaveTextContent('99999999');
    expect(fresh).not.toHaveTextContent('Cited in the summary');
    press(fresh);
    await waitFor(() => expect(original()).toHaveTextContent('A separately dated change.'));
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
  });
});
