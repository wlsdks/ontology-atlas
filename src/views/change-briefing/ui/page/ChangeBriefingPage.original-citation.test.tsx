import { openMixed, prepareSummary, press, pressButton } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const original = () => screen.getByTestId('briefing-original');
const backToSummary = async () => within(await screen.findByTestId('briefing-original')).getAllByRole('button', { name: 'Back to summary' })[0];

async function citeFirst() {
  press(await screen.findByRole('button', { name: 'Create period summary' }));
  const citation = within(await screen.findByTestId('briefing-theme')).getAllByRole('button', { name: 'Read source Keep map navigation readable' });
  return citation;
}

describe('Changes page citation return', () => {
  it('restores a citation return target without carrying the reader into another period', async () => {
    const page = await openMixed();
    await prepareSummary();
    const citation = (await citeFirst()).at(-1)!;
    press(citation);
    await waitFor(() => expect(original()).toHaveFocus());
    await page.leaveAndReturn();
    press(await backToSummary());
    const again = within(screen.getByTestId('briefing-theme')).getAllByRole('button', { name: 'Read source Keep map navigation readable' }).at(-1)!;
    await waitFor(() => expect(again).toHaveFocus());
    press(again);
    press(screen.getByRole('button', { name: 'Next period' }));
    await waitFor(() => expect(screen.queryByTestId('briefing-original')).toBeNull());
    press(screen.getByRole('button', { name: 'Previous period' }));
    expect(await screen.findByTestId('briefing-original')).toBeVisible();
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(1);
    expect(page.bridge.calls('git_briefing_pull_descriptions')).toHaveLength(1);
  });

  it('returns to the summary heading when the originating explanation was replaced', async () => {
    const page = await openMixed();
    await prepareSummary();
    press((await citeFirst())[0]);
    await waitFor(() => expect(original()).toHaveFocus());
    press(screen.getByRole('button', { name: 'Next period' }));
    await screen.findByRole('button', { name: 'Read latest PR descriptions' });
    press(await screen.findByTestId('briefing-summary-mode'));
    page.setMode('model-three');
    await pressButton('Rebuild summary');
    await pressButton('Create period summary');
    await waitFor(() => expect(screen.getAllByTestId('briefing-theme')).toHaveLength(3));
    press(screen.getByRole('button', { name: 'Previous period' }));
    press(await screen.findByTestId('briefing-originals'));
    expect(await screen.findByTestId('briefing-original')).toBeVisible();
    await page.leaveAndReturn();
    press(await backToSummary());
    await waitFor(() => expect(document.querySelector('#git-briefing-title')).toHaveFocus());
    expect(page.bridge.calls('source_briefing_chat')).toHaveLength(2);
  });
});
