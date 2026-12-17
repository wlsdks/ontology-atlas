import { openMixed, press, readDescriptions, rewriteFirstPull } from '@/tests/helpers/change-briefing-page-harness';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

describe('Changes page original title', () => {
  it.each(['[reason]: https://example.invalid/from-title', '```text'])('does not let the PR title %s change its body', async (descriptionTitle) => {
    const text = '## Changes\n\nBody uses [rationale][reason].';
    const page = await openMixed();
    rewriteFirstPull(page, text, descriptionTitle);
    await readDescriptions();
    press(screen.getByTestId('briefing-originals'));
    const rows = (await screen.findByTestId('briefing-sources')).querySelectorAll<HTMLElement>('[data-control="row"]');
    press(rows[0]);
    const original = await screen.findByTestId('briefing-original');
    expect(within(original).getByRole('heading', { name: 'Changes' })).toBeVisible();
    const reading = within(original).getByTestId('briefing-source-reading');
    expect(within(reading).queryAllByRole('link')).toHaveLength(0);
    expect(reading.querySelectorAll('pre')).toHaveLength(0);
    expect(reading).toHaveTextContent('Body uses [rationale][reason].');
    press(within(original).getByRole('button', { name: 'View raw text' }));
    expect(within(original).getByTestId('briefing-source-text').textContent).toBe(`${descriptionTitle}\n\n${text}`);
  });
});
