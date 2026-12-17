import { expectCoverage, openCoverage, openMixed, prepareSummary, press } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const create = async () => press(await screen.findByRole('button', { name: 'Create period summary' }));

describe('Changes page summary in parts', () => {
  async function prepareParts() {
    const page = await openMixed();
    page.setMode('batch');
    page.bridge.probe.capacity = 1800;
    press(screen.getAllByRole('button', { name: 'Refresh' })[0]);
    await expectCoverage('10 commit messages read');
    await prepareSummary();
    return page;
  }

  it('reads all fitting records once, then builds an overview from original passages', async () => {
    const page = await prepareParts();
    press(screen.getByRole('button', { name: 'Request details' }));
    expect(screen.getByRole('dialog', { name: 'Summarize this period' })).toHaveTextContent('one at a time');
    await create();
    await expectCoverage('All parts are done.');
    const requests = page.bridge.calls('source_briefing_chat');
    expect(JSON.parse(String(requests.at(-1)!.args.packet)).scope).toBe('overview-from-selected-original-passages');
    const ids = requests.slice(0, -1).flatMap(request => JSON.parse(String(request.args.packet)).sources.map((source: { id: string }) => source.id));
    expect(ids).toHaveLength(11);
    expect(new Set(ids).size).toBe(11);
    expect(String(requests.at(-1)!.args.packet)).not.toContain('The author reports 131 passing tests.');
    expect(requests.every(request => (request.args.expectedCapacity as { inputByteLimit: number }).inputByteLimit === 1800)).toBe(true);
    expect(page.bridge.probe.peak).toBe(1);
    await expectCoverage('11 of 11 commits and PRs sent');
    const coverage = await openCoverage();
    const parts = within(coverage).getByRole('combobox', { name: 'Read part summaries' });
    press(parts);
    press(await screen.findByRole('option', { name: /Commit notes.*Part 2 of/ }));
    await waitFor(() => expect(document.querySelector('#git-briefing-title')).toHaveTextContent('Part 2 of'));
    press(screen.getByTestId('briefing-settings'));
    expect((await screen.findByRole('link', { name: 'Choose model' })).getAttribute('href')).toContain('tab=models');
    await page.leaveAndReturn();
    await waitFor(() => expect(document.querySelector('#git-briefing-title')).toHaveTextContent('Part 2 of'));
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(requests.length);
  });

  it('retains attributed old parts but requires a new plan when native capacity changes', async () => {
    const page = await prepareParts();
    page.setMode('batch-stale');
    page.bridge.probe.failAt = 2;
    await create();
    await screen.findByRole('button', { name: 'Prepare new plan' });
    expect(document.querySelector('#git-briefing-title')).toHaveTextContent('Summary from the previous run');
    expect(screen.getByTestId('briefing-theme')).toBeVisible();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Continue with remaining parts' })).toBeNull();
    page.bridge.probe.capacity = 2000;
    press(screen.getByRole('button', { name: 'Prepare new plan' }));
    await create();
    await expectCoverage('All parts are done.');
    expect((page.bridge.calls('source_briefing_chat')[2].args.expectedCapacity as { inputByteLimit: number }).inputByteLimit).toBe(2000);
  });

  it('waits for an interrupted request to settle across a route away before continuing', async () => {
    const page = await prepareParts();
    page.bridge.probe.holdAt = 2;
    await create();
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2));
    await page.leaveAndReturn();
    await waitFor(() => expect(screen.getByTestId('briefing-narrative')).toHaveTextContent('Stopping the current request.'));
    expect(screen.queryByRole('button', { name: 'Continue with remaining parts' })).toBeNull();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2);
    page.bridge.probe.release();
    press(await screen.findByRole('button', { name: 'Continue with remaining parts' }));
    await expectCoverage('All parts are done.');
    expect(page.bridge.probe.peak).toBe(1);
  });
});
