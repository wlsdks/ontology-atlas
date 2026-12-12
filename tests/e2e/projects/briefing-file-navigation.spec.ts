import { expect, test } from '@playwright/test';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { installBriefingRuntime, openChangesFromRail, setBriefingMode } from './change-briefing-fixture';

// The app's smallest window: the list and the comparison stand side by side.
for (const [width, height] of [[1040, 720]] as const) {
  test(`finds a file beyond the first batch without scrolling the whole list at ${width}`, async ({ page }) => {
    await installBriefingRuntime(page);
    await mountDesktopVault(page);
    await openChangesFromRail(page);
    await page.getByTestId('briefing-source-browser').click();
    await setBriefingMode(page, 'long');
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.setViewportSize({ width, height });
    await page.getByTestId('briefing-area-mcp').click();
    const search = page.getByRole('searchbox', { name: 'Find a changed file', exact: true });
    await expect(search).toBeVisible();
    const list = page.getByTestId('briefing-file-list');
    const size = await list.evaluate(element => ({ height: element.clientHeight, content: element.scrollHeight }));
    expect(size.height).toBeLessThan(page.viewportSize()!.height / 2);
    expect(size.content).toBeGreaterThan(size.height);
    await search.fill('TOOL-60');
    const file = page.getByRole('button', { name: 'Show diff: mcp/src/tool-60.ts', exact: true });
    await expect(file).toBeVisible();
    await file.click();
    await expect(page.getByTestId('briefing-file-position')).toHaveText('File 1 of 1');
    if (width < 1024) {
      await page.getByRole('button', { name: 'Back to files', exact: true }).click();
      await expect(file).toBeFocused();
    }
    await expect(search).toHaveValue('TOOL-60');
    await expect(file).toHaveAttribute('aria-pressed', 'true');
    await search.fill('not-a-changed-file');
    await expect(list.getByRole('button')).toHaveCount(0);
    await search.fill('');
    await expect(file).toBeVisible();
  });
}

test('refreshes history instead of retrying an expired patch snapshot', async ({ page }) => {
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await openChangesFromRail(page);
  await page.getByTestId('briefing-source-browser').click();
  const range = await page.getByTestId('briefing-range').innerText();
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  await setBriefingMode(page, 'stale');
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  const patch = page.getByRole('region', { name: 'Diff: src/features/checkout/service.ts', exact: true });
  await expect(patch).toContainText('changed while it was being read');
  await setBriefingMode(page, 'changed-head');
  const reads = () => page.evaluate(() => (window as unknown as { __briefingProbe: { calls: { command: string }[] } }).__briefingProbe.calls.filter(call => call.command === 'git_change_briefing').length);
  const before = await reads();
  await patch.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect.poll(reads).toBe(before + 1);
  await expect(page.getByTestId('briefing-source-browser')).toBeFocused();
  await expect(page.getByTestId('briefing-overview')).toBeVisible();
  await expect(page.getByTestId('briefing-range')).toHaveText(range);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-patch')).toContainText('+limit = 20');
  const lastHead = await page.evaluate(() => (window as unknown as { __briefingProbe: { calls: { command: string; args: { head?: string } }[] } }).__briefingProbe.calls.filter(call => call.command === 'git_change_briefing_patch').at(-1)?.args.head);
  expect(lastHead).toBe('f'.repeat(40));
});
