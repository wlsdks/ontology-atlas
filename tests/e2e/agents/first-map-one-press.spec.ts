import { expect, test, type Page } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

/**
 * The start card's agent door sends its request with the one press, through the download and
 * connect (`docs/records/decisions/2026-12-02-first-map-one-run-prompt-no-docs-bootstrap-fb019286-b1ca-4f9a-a19b-f8e9bc5be881.md`).
 */

type HarnessWindow = {
  __atlasLibraryWorkHarness?: { snapshot(): { calls: Array<{ method: string }> } };
};

const prompts = (page: Page) =>
  page.evaluate(() => ((window as unknown as HarnessWindow).__atlasLibraryWorkHarness?.snapshot().calls ?? [])
    .filter((call) => call.method === 'session/prompt').length);

test('one press on the start card sends the first-map request without a second press', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, { files: { 'README.md': '# Shop\n\nAn online shop.\n' } });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/topology/');

  await page.getByTestId('start-step-cta-analyze').click();

  await expect.poll(() => prompts(page), { message: 'the request reaches the agent with no send press' }).toBe(1);
  await expect(page.getByTestId('acp-chat-panel').getByRole('textbox')).toHaveValue('');
});
