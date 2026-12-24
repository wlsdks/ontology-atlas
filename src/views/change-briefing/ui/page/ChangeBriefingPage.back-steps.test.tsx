import { openChanges, press } from '@/tests/helpers/change-briefing-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const reader = () => document.querySelector<HTMLElement>('[data-commit-reader]');
const rows = () => document.querySelectorAll<HTMLElement>('[data-digest-list="label:map"] [data-change-hash]');
const filesButton = () => within(reader()!).getByRole('button', { name: 'View files touched by this commit' });
const filesHeading = () => screen.queryByRole('heading', { name: /^Files: this commit/ });

/** Opens the third change of the digest's first group as its commit. */
async function openCommit() {
  const page = await openChanges({ mode: 'digest' });
  press(await screen.findByRole('tab', { name: 'Merged' }));
  await waitFor(() => expect(rows()).toHaveLength(18));
  const hash = rows()[2]!.dataset.changeHash!;
  press(rows()[2]!);
  press(within(screen.getByTestId('change-detail')).getByRole('button', { name: /^Read commit/ }));
  await waitFor(() => expect(reader()).toBeVisible());
  return { page, hash };
}

describe('Back over a commit read on Merged', () => {
  it('leaves the files, then the commit, and lands on the change it was opened from', async () => {
    const { page, hash } = await openCommit();
    expect(page.query()).toBe(`?commit=${hash}`);
    press(filesButton());
    await waitFor(() => expect(filesHeading()).toHaveFocus());
    expect(page.query()).toBe(`?commit=${hash}&files=commit`);

    await page.back();
    await waitFor(() => expect(filesButton()).toHaveFocus());
    expect(filesHeading()).toBeNull();
    await page.back();
    await waitFor(() => expect(rows()[2]).toHaveFocus());
    expect(screen.getByTestId('change-digest')).toBeVisible();
    expect(page.query()).toBe('');
  });

  it('takes the drawn ways back over the same places, so no Back after them does nothing', async () => {
    const { page, hash } = await openCommit();
    press(filesButton());
    press(await screen.findByRole('button', { name: 'Back to commit' }));
    await waitFor(() => expect(filesButton()).toHaveFocus());
    expect(page.query()).toBe(`?commit=${hash}`);
    press(filesButton());
    await waitFor(() => expect(filesHeading()).toBeVisible());
    press(screen.getByTestId('change-back-to-summary'));
    await waitFor(() => expect(screen.getByTestId('change-digest')).toBeVisible());
    expect(page.query()).toBe('');
    expect(page.step()).toBe(0);
  });

  it('leaves both steps for a tab, and keeps the focus on it', async () => {
    const { page } = await openCommit();
    press(screen.getByTestId('changes-tab-recheck'));
    await waitFor(() => expect(page.query()).toBe(''));
    expect(screen.getByTestId('changes-tab-recheck')).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByTestId('changes-tab-recheck')).toHaveFocus());
  });

  it('opens the commit an address names, and drops one the period does not hold', async () => {
    const { page, hash } = await openCommit();
    page.leave();
    const named = await openChanges({ mode: 'digest', address: `/en/changes/?commit=${hash}` });
    await waitFor(() => expect(reader()).toBeVisible());
    press(within(reader()!).getByRole('button', { name: 'Back to summary' }));
    await waitFor(() => expect(screen.getByTestId('change-digest')).toBeVisible());
    expect(named.query()).toBe('');
    named.leave();
    const gone = await openChanges({ mode: 'digest', address: `/en/changes/?commit=${'9'.repeat(40)}` });
    await waitFor(() => expect(gone.query()).toBe(''));
    expect(reader()).toBeNull();
  });
});
