import { openMixed, prepareSummary, press, refresh, reviewSummary } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const plan = () => screen.getByRole('dialog', { name: 'Summarize this period' });

describe('Changes page summary plan', () => {
  it('inspects sources and request details before sending, cancels and resets the next preview', async () => {
    const page = await openMixed();
    await prepareSummary();
    const facts = plan().querySelector('dl')!;
    expect(facts).toHaveTextContent('fixture-text-model');
    expect(facts).toHaveTextContent('http://localhost:11434');
    expect(screen.getByTestId('briefing-plan-requests')).toHaveAttribute('data-reading-parts', '1');
    const sources = within(plan()).getByRole('button', { name: 'Preview what will be sent' });
    const details = within(plan()).getByRole('button', { name: 'Request details' });
    expect(sources).toHaveAttribute('aria-expanded', 'false');
    expect(details).toHaveAttribute('aria-expanded', 'false');
    press(sources);
    press(within(plan()).getByRole('button', { name: 'Keep map navigation readable' }));
    expect(plan()).toHaveTextContent('131 author-reported tests passed.');
    press(details);
    expect(sources).toHaveAttribute('aria-expanded', 'false');
    expect(details).toHaveAttribute('aria-expanded', 'true');
    expect(plan().querySelector('#briefing-preview-sources')).toHaveAttribute('data-state', 'closed');
    expect(plan().querySelector('#briefing-preview-details')).toHaveTextContent('bytes');
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    press(within(plan()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Summarize this period' })).toBeNull());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Create summary' })).toHaveFocus());
    await reviewSummary();
    expect(within(plan()).getByRole('button', { name: 'Request details' })).toHaveAttribute('aria-expanded', 'false');
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
  });

  it('discloses the extra overview request and keeps oversized originals inspectable', async () => {
    const page = await openMixed();
    page.setMode('batch');
    page.bridge.probe.capacity = 1800;
    refresh();
    await prepareSummary();
    const requests = screen.getByTestId('briefing-plan-requests');
    const parts = Number(requests.getAttribute('data-reading-parts'));
    expect(parts).toBeGreaterThan(1);
    expect(requests).toHaveTextContent(String(parts + 1));
    expect(requests).toHaveTextContent('1,800');
    press(within(plan()).getByRole('button', { name: 'Preview what will be sent' }));
    fireEvent.click(within(plan()).getByRole('combobox', { name: 'Choose a request to preview' }));
    press((await screen.findAllByRole('option')).at(-1)!);
    await waitFor(() => expect(plan()).toHaveTextContent('Earlier work 8'));
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
    press(within(plan()).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Summarize this period' })).toBeNull());
    page.setMode('long-original');
    page.bridge.probe.capacity = 1000;
    await prepareSummary();
    press(within(plan()).getByRole('button', { name: /(?:commit or PR|commits or PRs) cannot be sent/ }));
    press(within(plan()).getByRole('button', { name: 'Keep map navigation readable' }));
    expect(plan()).toHaveTextContent('Original section 159');
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
  });

  it('expands and folds a long unbroken source title from the keyboard', async () => {
    const page = await openMixed();
    page.setMode('long-title');
    page.bridge.probe.capacity = 1000;
    await prepareSummary();
    press(within(plan()).getByRole('button', { name: /(?:commit or PR|commits or PRs) cannot be sent/ }));
    const title = within(plan()).getByRole('button', { name: /LongUnbrokenPullRequestTitle/ });
    press(title);
    expect(title).toHaveAttribute('aria-expanded', 'true');
    press(title);
    expect(title).toHaveAttribute('aria-expanded', 'false');
  });
});
