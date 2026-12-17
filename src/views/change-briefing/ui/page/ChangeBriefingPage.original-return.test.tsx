import { openMixed, press, readDescriptions } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const original = () => screen.getByTestId('briefing-original');
const backToSummary = () => within(original()).getAllByRole('button', { name: 'Back to summary' })[0];

describe('Changes page originals and their return', () => {
  it('opens a recorded original without starting a model or PR request and returns to its row', async () => {
    const page = await openMixed();
    const recent = await screen.findByTestId('briefing-recent-originals');
    expect(screen.getAllByText(/PR descriptions not read/).length).toBeGreaterThan(0);
    const row = within(recent).getByRole('button', { name: /author claim: changed checkout/ });
    press(row);
    expect(await screen.findByTestId('briefing-original')).toHaveTextContent('Why: keep the return action visible.');
    press(backToSummary());
    await waitFor(() => expect(row).toHaveFocus());
    expect(page.bridge.probe.calls.filter(call => ['source_briefing_chat', 'git_briefing_pull_descriptions'].includes(call.command))).toEqual([]);
  });

  it('returns to the long original after a route away, then to its row', async () => {
    const page = await openMixed();
    page.setMode('long-original');
    await readDescriptions();
    press(screen.getByTestId('briefing-originals'));
    const row = await screen.findByRole('button', { name: /Keep map navigation readable\s*PR #2925/ });
    press(row);
    await waitFor(() => expect(original()).toHaveTextContent('Original section 159'));
    await page.leaveAndReturn();
    await waitFor(() => expect(original()).toHaveTextContent('Original section 159'));
    await waitFor(() => expect(original()).toHaveFocus());
    press(within(original()).getAllByRole('button', { name: 'Back to commits and PRs' })[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: /Keep map navigation readable\s*PR #2925/ })).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(1);
  });

  it('retains the expanded source list and the original return row across routes', async () => {
    const page = await openMixed();
    page.setMode('source-pages');
    press(screen.getAllByRole('button', { name: 'Refresh' })[0]);
    await waitFor(() => expect(page.bridge.calls('git_change_briefing').length).toBeGreaterThan(1));
    press(screen.getByTestId('briefing-originals'));
    const sources = await screen.findByTestId('briefing-sources');
    press(await within(sources).findByRole('button', { name: /^Show \d+ more$/ }));
    const row = () => screen.getByTestId('briefing-sources').querySelectorAll<HTMLElement>('[data-control="row"]')[44];
    const label = row().textContent;
    press(row());
    const title = within(await screen.findByTestId('briefing-original')).getAllByRole('heading')[0].textContent;
    await page.leaveAndReturn();
    await waitFor(() => expect(within(original()).getAllByRole('heading')[0]).toHaveTextContent(title!));
    await waitFor(() => expect(original()).toHaveFocus());
    press(within(original()).getAllByRole('button', { name: 'Back to commits and PRs' })[0]);
    await waitFor(() => expect(row()).toHaveFocus());
    expect(row().textContent).toBe(label);
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(0);
  });
});
