import { openMixed, prepareSummary, press } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const create = async () => press(await screen.findByRole('button', { name: 'Create period summary' }));

describe('Changes page summary runs', () => {
  it('keeps combined and commit explanations separate after running both and returning', async () => {
    const page = await openMixed();
    press(await screen.findByRole('button', { name: 'Read GitHub PR descriptions' }));
    press(await screen.findByRole('button', { name: 'Create summary' }));
    await create();
    await screen.findByText('Readable map navigation');
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    press(screen.getByRole('radio', { name: 'Commits' }));
    press(await screen.findByRole('button', { name: 'Prepare a commit summary' }));
    expect(screen.queryAllByRole('heading', { level: 3, name: 'Readable map navigation' }).filter(heading => !heading.closest('[hidden]'))).toHaveLength(0);
    press(await screen.findByRole('button', { name: 'Summarize commit messages only' }));
    await create();
    await screen.findByText('Commit notes');
    press(screen.getByTestId('briefing-mixed'));
    expect(screen.getByText('Readable map navigation')).toBeVisible();
    await page.leaveAndReturn();
    expect(await screen.findByText('Readable map navigation')).toBeVisible();
  });

  it('serializes combined and commit requests and keeps Stop reachable after leaving', async () => {
    const page = await openMixed();
    press(await screen.findByRole('button', { name: 'Read GitHub PR descriptions' }));
    press(await screen.findByRole('button', { name: 'Create summary' }));
    const start = await screen.findByRole('button', { name: 'Create period summary' });
    page.bridge.probe.hold = true;
    press(start);
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1));
    press(screen.getByRole('button', { name: 'Back to PRs' }));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    press(screen.getByRole('radio', { name: 'Commits' }));
    press(await screen.findByRole('button', { name: 'Prepare a commit summary' }));
    press(await screen.findByRole('button', { name: 'Summarize commit messages only' }));
    await create();
    await waitFor(() => expect(page.bridge.calls('llm_chat_cancel')).toHaveLength(1));
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
    page.bridge.probe.release();
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2));
    await screen.findByText('Commit notes');
    expect(page.bridge.probe.peak).toBe(1);
  });

  it('returns to the original when a retry removes the rejected-response opener', async () => {
    const page = await openMixed();
    await prepareSummary();
    page.setMode('model-invalid');
    await create();
    await screen.findByTestId('briefing-error');
    press(screen.getByTestId('briefing-originals'));
    press(await screen.findByRole('button', { name: /Keep map navigation readable\s*PR #2925/ }));
    const original = await screen.findByTestId('briefing-original');
    await waitFor(() => expect(original).toHaveFocus());
    press(screen.getByRole('button', { name: 'Show the rejected response' }));
    page.setMode('ready');
    page.bridge.probe.hold = true;
    const dialog = await screen.findByTestId('briefing-coverage-dialog');
    press(within(dialog).getByRole('button', { name: 'Retry part 1' }));
    press(within(dialog).getByRole('button', { name: 'Close coverage' }));
    await waitFor(() => expect(screen.queryByTestId('briefing-coverage-dialog')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('briefing-original')).toHaveFocus());
    // Only a request already sent can be released.
    await waitFor(() => expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2));
    page.bridge.probe.release();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.getByTestId('briefing-original')).toHaveFocus();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2);
  });
});
