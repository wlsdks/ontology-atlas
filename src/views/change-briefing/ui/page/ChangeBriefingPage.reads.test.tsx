import { choosePeriod, openChanges, openOriginals, refresh, setAnchor } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const range = () => screen.getByTestId('briefing-range');

describe('Changes page reads', () => {
  it.each(['partial', 'empty', 'stale', 'git-refused', 'not-repository'])('keeps the period usable when the evidence is %s', async (mode) => {
    const page = await openChanges();
    await openOriginals();
    fireEvent.click(screen.getByTestId('briefing-source-browser'));
    await screen.findByTestId('briefing-ready');
    page.setMode(mode);
    refresh();
    if (mode === 'partial') await screen.findByTestId('briefing-ready');
    else await screen.findByTestId('briefing-status');
    expect(range()).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Period' })).toBeEnabled();
    if (mode === 'stale') expect(screen.queryByTestId('briefing-ready')).toBeNull();
  });

  it('never presents an empty partial read as proof that the period has no commits', async () => {
    const page = await openChanges();
    await openOriginals();
    fireEvent.click(screen.getByTestId('briefing-source-browser'));
    await screen.findByTestId('briefing-ready');
    page.setMode('partial-empty');
    refresh();
    await screen.findAllByText('Only part of this period was read. Narrow the dates to see all of it.');
    expect(screen.queryByText('No commits found in this period.')).toBeNull();
  });

  it('ignores an older period response after the next scope has loaded', async () => {
    const page = await openChanges();
    await openOriginals();
    fireEvent.click(screen.getByTestId('briefing-source-browser'));
    await screen.findByTestId('briefing-ready');
    page.bridge.probe.hold = true;
    page.setMode('empty');
    fireEvent.click(screen.getByRole('button', { name: 'Previous period' }));
    await screen.findByTestId('briefing-status');
    page.setMode('ready');
    fireEvent.click(screen.getByRole('button', { name: 'Next period' }));
    await screen.findByTestId('briefing-ready');
    page.bridge.probe.release();
    await waitFor(() => expect(page.bridge.probe.hold).toBe(false));
    expect(screen.getByTestId('briefing-ready')).toBeInTheDocument();
  });

  it('recovers an ungranted repository in one press of its named folder', async () => {
    const page = await openChanges();
    page.setMode('ungranted');
    refresh();
    const stage = await screen.findByTestId('briefing-stage');
    expect(stage).toHaveAttribute('data-briefing-state', 'ungranted');
    expect(within(stage).getByTestId('connect-stage')).toBeVisible();
    expect(within(stage).queryByRole('img'), 'no made-up day stands before the button').toBeNull();
    expect(stage).toHaveTextContent('/source/storefront');
    expect(screen.queryByTestId('briefing-range')).toBeNull();
    page.setMode('ready');
    fireEvent.click(within(stage).getByRole('button', { name: 'Choose storefront' }));
    await waitFor(() => expect(screen.queryByTestId('briefing-stage')).toBeNull());
    expect(range()).toBeInTheDocument();
  });

  it('says a choice lasts until Atlas quits when a newer Atlas wrote the code folders', async () => {
    const page = await openChanges();
    page.setMode('ungranted-newer');
    refresh();
    const stage = await screen.findByTestId('briefing-stage');
    expect(stage).toHaveAttribute('data-briefing-state', 'ungranted');
    expect(stage).toHaveTextContent('Choose storefront to read it until you quit Atlas.');
    expect(stage).not.toHaveTextContent('every time after');
  });

  it('returns from another route to the same calendar range and selected comparison, until the head moves', async () => {
    const page = await openChanges();
    await openOriginals();
    fireEvent.click(screen.getByTestId('briefing-source-browser'));
    await screen.findByTestId('briefing-ready');
    await choosePeriod('Month');
    setAnchor('2024-02-20');
    fireEvent.click(await screen.findByTestId('briefing-group-capabilities/checkout'));
    fireEvent.click(screen.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts' }));
    await screen.findByTestId('briefing-patch');
    expect(screen.getByRole('link', { name: 'Show capability on map' }).getAttribute('href')).toMatch(/^\/en\/topology\//);
    await page.leaveAndReturn();
    await openOriginals();
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Month');
    expect(range()).toHaveTextContent('February 2024');
    expect(await screen.findByTestId('briefing-group-capabilities/checkout')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
    page.setMode('changed-head');
    refresh();
    await waitFor(() => expect(screen.getByTestId('briefing-group-capabilities/checkout')).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.queryByTestId('briefing-patch')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Month');
  });
});
