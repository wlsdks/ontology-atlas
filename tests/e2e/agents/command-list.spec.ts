import { expect, test } from '@playwright/test';

import { seedFirstRunSeen } from '../first-run-seed';
import { installLibraryWorkHarness } from '../library-work-harness';
import { openFolderFromFirstRun } from '../open-folder';

const OWN = [
  { name: 'merge', what: 'Land a finished branch after one review.' },
  { name: 'apps/web:deploy', what: 'Send the website to its host.' },
];

test('a slash lists the commands, and the keyboard finds and runs one without leaving the box', async ({ page }) => {
  await seedFirstRunSeen(page);
  const { agents } = await installLibraryWorkHarness(page, { runtimeIds: ['claude-acp', 'codex-acp'], commands: OWN });
  await openFolderFromFirstRun(page, 'en');
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('moru').click();
  const panel = page.getByTestId('agent-talk-panel').filter({ visible: true });
  const box = panel.getByRole('textbox');
  const sheet = page.getByTestId('talk-commands');
  const active = sheet.getByRole('option', { selected: true });

  await box.focus();
  await page.keyboard.type('/');
  await expect(active).toContainText('/context');
  await expect(sheet.getByRole('option')).toHaveCount(14);
  for (let step = 0; step < 13; step += 1) await page.keyboard.press('ArrowDown');
  await expect(active).toContainText('/apps/web:deploy');
  await expect(active, 'the list follows the keyboard').toBeInViewport({ ratio: 1 });

  await page.keyboard.type('mer');
  await expect(sheet.getByRole('option')).toHaveCount(1);
  await expect(sheet, 'no row is marked, and the line says what Enter does').toContainText('Enter writes /merge.');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(box).toHaveValue('/mer');
  await expect(panel, 'Escape closed the list alone').toBeVisible();

  await box.fill('');
  await page.keyboard.type('/mer');
  await page.keyboard.press('Enter');
  await expect(box, 'one of their own is written whole before it runs').toHaveValue('/merge');
  await expect(active).toContainText('/merge');
  await page.keyboard.press('Enter');
  await expect(box).toHaveValue('');
  await expect(sheet).toBeHidden();
  await expect.poll(() => agents.calls.flatMap((call) => (call.method === 'opened' ? [call.params.message] : []))).toEqual(['/merge']);
});
