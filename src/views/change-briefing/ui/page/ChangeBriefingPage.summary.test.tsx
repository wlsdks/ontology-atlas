import { expectCoverage, openMixed, prepareSummary, press, readDescriptions, reviewSummary } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const create = async () => press(await screen.findByRole('button', { name: 'Create period summary' }));

describe('Changes page summary', () => {
  it('keeps progress and Stop reachable while reading Code', async () => {
    const page = await openMixed();
    await prepareSummary();
    page.bridge.probe.hold = true;
    await create();
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1));
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    press(screen.getByTestId('briefing-source-browser'));
    expect(screen.getByTestId('briefing-code-heading')).toBeVisible();
    const stop = screen.getByRole('button', { name: 'Stop' });
    expect(stop).toBeVisible();
    expect(screen.getByTestId('briefing-narrative')).not.toHaveTextContent('This summary is partial');
    press(stop);
    await waitFor(() => expect(page.bridge.calls('llm_chat_cancel')).toHaveLength(1));
    page.bridge.probe.release();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.getByTestId('briefing-code-heading')).toBeVisible();
    press(screen.getByTestId('briefing-mixed'));
    await waitFor(() => expect(screen.getByTestId('briefing-period-run')).toHaveTextContent('Summary stopped'));
  });

  it('can enrich a commit-only explanation with newly fetched PR descriptions', async () => {
    const page = await openMixed();
    press(screen.getByRole('button', { name: 'Summarize commit messages only' }));
    await create();
    await screen.findByTestId('briefing-theme');
    await readDescriptions();
    await expectCoverage('Prepare a new plan to continue.');
    await reviewSummary();
    await create();
    await waitFor(() => expect(screen.getByTestId('briefing-theme')).toHaveTextContent('53 ms and 57 ms'));
    press(screen.getByTestId('briefing-originals'));
    press(screen.getByTestId('briefing-originals'));
    await waitFor(() => expect(screen.getByTestId('briefing-sources')).toHaveTextContent('Sent, but not summarized'));
    const request = page.bridge.calls('source_briefing_chat').at(-1)!;
    expect(JSON.parse(String(request.args.packet)).coverage).toMatchObject({ collectedCommits: 2, collectedPrs: 1, excludedRecords: 0, prLookup: { status: 'measured', unchecked: 0 } });
  });

  it('invalidates a local explanation when empty PR lookup coverage changes', async () => {
    const page = await openMixed();
    page.setMode('pr-unavailable');
    await readDescriptions();
    press(screen.getByRole('button', { name: 'Summarize commit messages only' }));
    await create();
    await screen.findByTestId('briefing-theme');
    page.setMode('pr-empty');
    await readDescriptions();
    await expectCoverage('Prepare a new plan to continue.');
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
  });

  it('restores focus to the summary button when the period preview closes by Escape', async () => {
    const page = await openMixed();
    await readDescriptions();
    const trigger = await screen.findByRole('button', { name: 'Create summary' });
    press(trigger);
    const dialog = await screen.findByRole('dialog', { name: 'Summarize this period' });
    fireEscape(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Summarize this period' })).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(0);
  });

  it.each(['model-post-audit', 'model-finalize-audit'])('does not claim no transmission after a post-response audit failure: %s', async (mode) => {
    const page = await openMixed();
    await prepareSummary();
    page.setMode(mode);
    await create();
    const error = await screen.findByTestId('briefing-error');
    expect(error).toHaveAttribute('data-briefing-error', 'auditFailed');
    expect(error).toHaveTextContent('The request may already have been sent.');
    expect(error).not.toHaveTextContent('No new analysis was sent');
    expect(screen.queryByTestId('briefing-theme')).toBeNull();
    await expectCoverage('3 not confirmed as delivered');
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
  });
});

function fireEscape(target: HTMLElement) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}
