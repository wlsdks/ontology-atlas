import { expect, test } from '@playwright/test';
import { openOriginals, setBriefingMode } from './change-briefing-fixture';
import { calls, enter, expectCoverage, prepare, readPrs } from './git-pr-briefing-helpers';

/*
 * What each saved-copy outcome says (unavailable, unsupported, a failed save or delete), which copy
 * is session-only after a delete, and that a held saved-copy answer never lands after a read or a
 * delete are proven beside `pull-read.ts`, `pr-copy.ts`, `SavedPullCopies.tsx` and
 * `BriefingNarrative.saved-copies.test.tsx`. These walks keep a reload without network and the
 * keyboard path through settings.
 */

test('reopens saved originals after reload without network and keeps versions after failed refresh', async ({ page }) => {
  await enter(page); await prepare(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.reload();
  await openOriginals(page);
  await page.getByTestId('briefing-mixed').click();
  await expectCoverage(page, 'Opened 1 saved PR description. GitHub has not been checked for newer versions.');
  expect(await calls(page, 'git_briefing_pull_descriptions')).toHaveLength(0);
  expect(await calls(page, 'source_briefing_chat')).toHaveLength(0);
  await page.getByTestId('briefing-originals').click();
  const row=page.getByRole('button', { name: /Keep map navigation readable PR #2925/ });
  await expect(row).toContainText('Saved PR description');
  await row.click();
  await expect(page.getByTestId('briefing-original')).toContainText('53 ms and 57 ms');
  await expect(page.getByTestId('briefing-original')).not.toContainText('2026-10-25T01:00:00Z');
  await expect(page.getByTestId('briefing-original')).toContainText('2026');
  await page.getByTestId('briefing-original').getByRole('button', { name: 'Back to commits and PRs', exact: true }).first().click();
  await expect(row).toBeFocused();
  await setBriefingMode(page,'pr-rate-limited');
  await readPrs(page);
  await expectCoverage(page, '1 PR description read');
  await expect(row).toContainText('Saved PR description');
  await page.reload();
  await openOriginals(page);
  await page.getByTestId('briefing-mixed').click();
  await expectCoverage(page, 'Opened 1 saved PR description');
  expect(await calls(page,'git_briefing_pull_descriptions')).toHaveLength(0);
});

test('opens settings by keyboard and returns focus without clearing copies', async ({ page }) => {
  await enter(page);
  const trigger = page.getByTestId('briefing-settings');
  await trigger.focus(); await trigger.press('Enter');
  const dialog = page.getByTestId('briefing-settings-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close settings', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(await calls(page, 'git_briefing_clear_saved_pulls')).toHaveLength(0);
});
