import { expect, test } from '@playwright/test';
import en from '../../../messages/en.json' with { type: 'json' };
import { mkdirSync } from 'node:fs';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { installBriefingRuntime, openChangesFromRail, openOriginals, setBriefingMode } from './change-briefing-fixture';

async function capture(page: import('@playwright/test').Page, state: string) {
  const folder = process.env.ATLAS_BRIEFING_PROOF;
  if (!folder) return;
  mkdirSync(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/state-${state}.png` });
}

async function enter(page: import('@playwright/test').Page) {
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await openChangesFromRail(page);
  await page.getByTestId('briefing-source-browser').click();
  await expect(page.getByTestId('briefing-ready')).toBeVisible();
}

test('reads grouped source evidence and actual changed lines without leaving Atlas', async ({ page }) => {
  await enter(page);
  const group = page.getByTestId('briefing-group-capabilities/checkout');
  await group.click();
  await expect(page.getByRole('region', { name: 'Code changes', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-patch')).toContainText('-limit = 10\n+limit = 20');
  await expect(page.getByTestId('briefing-group-unmapped')).toBeHidden();
  await page.getByRole('button', { name: 'Back to list', exact: true }).click();
  await expect(group).toBeFocused();
  await expect(group).toHaveAttribute('aria-pressed', 'false');
  await group.click();
  await page.getByTestId('briefing-comparison').click();
  await page.getByTestId('briefing-net-paths').click();
  await page.getByRole('button', { name: 'Show diff: outside-period.ts', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Diff: outside-period.ts', exact: true })).toContainText('outside-period.ts');
});

test('navigates calendar periods and applies an inclusive custom interval', async ({ page }) => {
  await enter(page);
  await page.getByRole('combobox', { name: 'Period', exact: true }).click();
  await page.getByRole('option', { name: 'Month', exact: true }).click();
  await page.getByRole('button', { name: 'Choose dates', exact: true }).click();
  await page.getByLabel('Date in this period', { exact: true }).fill('2024-02-20');
  await page.getByTestId('briefing-dates-dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('briefing-range')).toHaveText('February 2024');
  await page.getByRole('button', { name: 'Next period', exact: true }).click();
  await expect(page.getByTestId('briefing-range')).toHaveText('March 2024');
  await page.getByRole('combobox', { name: 'Period', exact: true }).click();
  await page.getByRole('option', { name: 'Custom dates', exact: true }).click();
  await page.getByLabel('Start date', { exact: true }).fill('2024-02-29');
  await page.getByLabel('End date', { exact: true }).fill('2024-02-28');
  await expect(page.getByTestId('briefing-dates-dialog').getByRole('alert')).toBeVisible();
  await capture(page, 'invalid-dates');
  await page.getByLabel('End date', { exact: true }).fill('2024-02-29');
  await page.getByRole('button', { name: 'Show this period', exact: true }).click();
  await expect(page.getByTestId('briefing-range')).toHaveText('Feb 29, 2024');
  await expect.poll(() => page.evaluate(() => {
    const calls = (window as unknown as { __briefingProbe: { calls: { args: Record<string, unknown> }[] } }).__briefingProbe.calls;
    const last = calls.filter(call => typeof call.args.startEpoch === 'number').at(-1)!.args;
    return [last.startEpoch, last.endEpoch];
  })).toEqual([new Date('2024-02-29T00:00:00').getTime() / 1000, new Date('2024-03-01T00:00:00').getTime() / 1000]);
});

test('preserves date recovery for partial, empty, stale and missing source evidence', async ({ page }) => {
  await enter(page);
  // One page: each Refresh replaces the period's evidence, so every state is read after the same press.
  for (const mode of ['partial', 'empty', 'stale', 'no-history'] as const) {
    await test.step(mode, async () => {
      await setBriefingMode(page, mode);
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      if (mode === 'partial') await expect(page.getByTestId('briefing-ready')).toBeVisible();
      else await expect(page.getByTestId('briefing-status')).toBeVisible();
      // Recovery is another period: the range and its period choice stay usable whatever the evidence said.
      await expect(page.getByTestId('briefing-range')).toBeVisible();
      await expect(page.getByRole('combobox', { name: 'Period' })).toBeEnabled();
      await capture(page, mode);
      if (mode === 'stale') await expect(page.getByTestId('briefing-ready')).toHaveCount(0);
    });
  }
});

test('recovers an ungranted repository in one press of its named folder', async ({ page }) => {
  await enter(page);
  await page.getByTestId('change-back-to-summary').click();
  await setBriefingMode(page, 'ungranted');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const stage = page.getByTestId('briefing-stage');
  await expect(stage).toHaveAttribute('data-briefing-state', 'ungranted');
  await expect(stage.getByTestId('preview-stage')).toHaveAttribute('data-specimen', 'merge');
  await expect(stage).toContainText('/source/storefront');
  await expect(page.getByTestId('briefing-range')).toHaveCount(0);
  await capture(page, 'ungranted');
  await setBriefingMode(page, 'ready');
  await stage.getByRole('button', { name: 'Choose storefront', exact: true }).click();
  await expect(page.getByTestId('briefing-stage')).toHaveCount(0);
  await expect(page.getByTestId('briefing-range')).toBeVisible();
});

for (const mode of ['binary', 'truncated', 'revert', 'patch-error'] as const) {
  test(`keeps surrounding evidence when the file comparison is ${mode}`, async ({ page }) => {
    await enter(page);
    await setBriefingMode(page, mode);
    await page.getByTestId('briefing-group-capabilities/checkout').click();
    await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
    const evidence = page.getByRole('region', { name: 'Code changes', exact: true });
    if (mode === 'binary') await expect(evidence).toContainText('binary');
    if (mode === 'truncated') await expect(evidence).toContainText('32 KiB');
    if (mode === 'revert') await expect(evidence).toContainText('same in both commits');
    if (mode === 'patch-error') await expect(page.getByRole('button', { name: 'Retry diff', exact: true })).toBeVisible();
    await page.getByRole('radio', { name: 'Commits', exact: true }).click();
    await expect(evidence).toBeHidden();
    await expect(page.getByRole('button', { name: /author claim: changed checkout/ })).toBeVisible();
    await capture(page, mode);
  });
}

test('ignores an older period response after the next scope has loaded', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => { const probe = (window as unknown as { __briefingProbe: { hold: boolean; mode: string } }).__briefingProbe; probe.hold = true; probe.mode = 'empty'; });
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  await expect(page.getByTestId('briefing-status')).toBeVisible();
  await capture(page, 'loading');
  await setBriefingMode(page, 'ready');
  await page.getByRole('button', { name: 'Next period', exact: true }).click();
  await expect(page.getByTestId('briefing-ready')).toBeVisible();
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { release(): void } }).__briefingProbe.release(); });
  await expect(page.getByTestId('briefing-ready')).toBeVisible();
});

test('does not insert an obsolete file comparison into a newly selected group', async ({ page }) => {
  await enter(page);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  await page.evaluate(() => { const probe = (window as unknown as { __briefingProbe: { hold: boolean; holdCommand: string } }).__briefingProbe; probe.holdCommand = '_patch'; probe.hold = true; });
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  await expect(page.getByText('Reading the diff for this file…', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to list', exact: true }).click();
  await page.getByTestId('briefing-group-unmapped').click();
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { release(): void } }).__briefingProbe.release(); });
  await expect(page.getByTestId('briefing-patch')).toHaveCount(0);
  await expect(page.getByTestId('briefing-group-unmapped')).toHaveAttribute('aria-pressed', 'true');
});

test('returns from the map to the same calendar range and selected comparison', async ({ page }) => {
  await enter(page);
  await page.getByRole('combobox', { name: 'Period', exact: true }).click();
  await page.getByRole('option', { name: 'Month', exact: true }).click();
  await page.getByRole('button', { name: 'Choose dates', exact: true }).click();
  await page.getByLabel('Date in this period', { exact: true }).fill('2024-02-20');
  await page.getByTestId('briefing-dates-dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-patch')).toBeVisible();
  await page.getByRole('link', { name: 'Show capability on map', exact: true }).click();
  await expect(page).toHaveURL(/\/topology\//);
  await openChangesFromRail(page);
  await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toContainText('Month');
  await expect(page.getByTestId('briefing-range')).toHaveText('February 2024');
  await expect(page.getByTestId('briefing-group-capabilities/checkout')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('briefing-patch')).toContainText('+limit = 20');
  await setBriefingMode(page, 'changed-head');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByTestId('briefing-group-capabilities/checkout')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('briefing-patch')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toContainText('Month');
});

test('keeps the window title bar in place while a long change list scrolls under it', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-group-unmapped').click();
  const main = page.locator('#main');
  await main.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await expect.poll(() => main.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('[data-page-header-row]')).toBeInViewport({ ratio: 1 });
});

test('narrows unmapped evidence by literal source area and expands every counted file', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-group-unmapped').click();
  await page.getByRole('button', { name: 'mcp · 61', exact: true }).click();
  const evidence = page.getByRole('region', { name: 'Code changes', exact: true });
  await expect(evidence.getByRole('button', { name: /^Show diff: mcp\// })).toHaveCount(40);
  await evidence.getByRole('button', { name: 'Show 21 more files', exact: true }).click();
  await expect(evidence.getByRole('button', { name: /^Show diff: mcp\// })).toHaveCount(61);
  await expect(evidence.getByRole('button', { name: 'Show diff: mcp/src/tool-40.ts', exact: true })).toBeFocused();
  await evidence.getByRole('button', { name: 'By folder', exact: true }).click();
  await expect(page.getByRole('button', { name: 'mcp · 61', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await capture(page, 'source-area-expanded');
  await page.getByRole('button', { name: 'All changes not linked to a capability', exact: true }).click();
  await expect(evidence.getByRole('button', { name: 'Show diff: 한글/unmapped.ts', exact: true })).toBeVisible();
});

test('draws the prerendered stage settled as soon as reduced motion is known', async ({ page }) => {
  await installBriefingRuntime(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/changes/?guides=off');
  const faintestMarkOpacity = await page.waitForFunction(() => {
    const stage = document.querySelector('[data-testid="briefing-stage"][data-reduced-motion="true"]');
    const plate = stage?.querySelector('[data-testid="preview-stage"][data-resting="true"] figure[data-preview-run="still"]');
    if (!stage || !plate) return null;
    const marks = [stage, plate];
    return { value: Math.min(...marks.map(mark => Number(getComputedStyle(mark).opacity))) };
  }, undefined, { polling: 'raf' });
  expect((await faintestMarkOpacity.jsonValue())?.value).toBe(1);
});

test('never presents an empty partial read as proof that the period has no commits', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'partial-empty');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Only part of this period was read. Narrow the dates to see all of it.', { exact: true })).toBeVisible();
  await expect(page.getByText('No commits found in this period.', { exact: true })).toHaveCount(0);
});


test('opens a literal source area directly from the overview and returns focus to its entry', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const area = page.getByTestId('briefing-area-mcp');
  await area.click();
  const evidence = page.getByRole('region', { name: 'Code changes', exact: true });
  await expect(evidence.getByRole('heading', { name: 'mcp', exact: true })).toBeVisible();
  await expect(evidence.getByRole('button', { name: /^Show diff: mcp\// })).toHaveCount(40);
  await expect(evidence.getByRole('button', { name: 'Show diff: 한글/unmapped.ts', exact: true })).toHaveCount(0);
  await evidence.getByRole('button', { name: 'Show diff: mcp/src/tool-0.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-patch')).toBeVisible();
  await expect(page.getByTestId('briefing-file-list')).toBeVisible();
  await evidence.getByRole('button', { name: 'Show diff: mcp/src/tool-1.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-file-list')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Diff: mcp/src/tool-1.ts', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to list', exact: true }).click();
  await expect(area).toBeFocused();
  await expect(area).toHaveAttribute('aria-pressed', 'false');
});


test('keeps file switching reachable during a long diff and scopes navigation to its area', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'long');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-area-mcp').click();
  await page.getByRole('button', { name: 'Show diff: mcp/src/tool-0.ts', exact: true }).click();
  await expect(page.getByTestId('briefing-patch')).toContainText('value259');
  const navigation = page.getByRole('navigation', { name: 'Files in this group', exact: true });
  await expect(navigation).toBeVisible();
  await page.evaluate(() => {
    document.querySelector('[data-testid="briefing-patch"]')?.scrollIntoView({ block: 'start' });
    const main = document.querySelector('main');
    if (main) main.scrollTop += 800;
  });
  await expect(navigation).toBeInViewport();
  await expect(navigation.getByRole('button', { name: 'Previous file', exact: true })).toBeDisabled();
  const next = navigation.getByRole('button', { name: 'Next file', exact: true });
  await next.press('Enter');
  await expect(page.getByRole('region', { name: 'Diff: mcp/src/tool-1.ts', exact: true })).toBeVisible();
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(page.getByRole('region', { name: 'Diff: mcp/src/tool-2.ts', exact: true })).toBeVisible();
  await expect(page.getByTestId('briefing-file-list')).toBeVisible();
  await page.getByRole('button', { name: 'Show diff: mcp/src/tool-39.ts', exact: true }).click();
  await next.click();
  await expect(page.getByTestId('briefing-file-position')).toHaveText('File 41 of 61');
  const current = page.getByRole('button', { name: 'Show diff: mcp/src/tool-40.ts', exact: true });
  await expect(current).toBeVisible();
  await expect(current).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Show diff: mcp/src/tool-60.ts', exact: true }).click();
  await expect(next).toBeDisabled();
  await expect(page.getByTestId('briefing-file-position')).toHaveText('File 61 of 61');
  await page.getByTestId('briefing-comparison').click();
  await page.getByTestId('briefing-net-paths').click();
  await page.getByRole('button', { name: 'Show diff: outside-period.ts', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Diff: outside-period.ts', exact: true })).toBeVisible();
  await expect(navigation).toHaveCount(0);
});


test('starts from a cold native launch and reads source history without opening an ontology', async ({ page }) => {
  await installBriefingRuntime(page);
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/en/');
  await page.getByRole('link', { name: new RegExp(`^${en.gitBriefing.title}`) }).click();
  await expect(page.locator('[data-tabbar=primary]')).toHaveCount(0);
  await expect(page).toHaveURL(/\/changes/);
  await page.getByRole('button', { name: en.gitBriefing.connectRepository, exact: true }).click();
  await openOriginals(page);
  await page.getByTestId('briefing-source-browser').click();
  await expect(page.getByTestId('briefing-ready')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Period', exact: true }).click();
  await page.getByRole('option', { name: 'Month', exact: true }).click();
  await page.getByRole('button', { name: 'Choose dates', exact: true }).click();
  await page.getByLabel('Date in this period', { exact: true }).fill('2026-10-25');
  await page.getByTestId('briefing-dates-dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('briefing-settings').click();
  await page.getByRole('link', { name: 'Choose model', exact: true }).click();
  await expect(page).toHaveURL(/tab=models/);
  await expect(page.locator('[data-tabbar=primary]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to summary', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Period', exact: true })).toHaveText('Month');
  await expect(page.getByTestId('briefing-range')).toHaveText('October 2026');
  await page.getByTestId('briefing-group-unmapped').click();
  await page.getByRole('radio', { name: 'Commits', exact: true }).click();
  await page.getByRole('button', { name: /author claim: changed checkout; not independently verified/ }).click();
  await expect(page.locator('pre').filter({ hasText: 'Why: keep the return action visible.' })).toBeVisible();
  const calls = await page.evaluate(() => (window as unknown as { __briefingProbe: { calls: { command: string; args: Record<string, unknown> }[] } }).__briefingProbe.calls);
  expect(calls.some(call => call.command === 'git_source_briefing' && call.args.sourcePath === '/source/storefront' && !('vaultPath' in call.args))).toBe(true);
  await expect(page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true })).toHaveCount(0);
});

test('opens code context from a labelled control and returns focus when it closes', async ({ page }) => {
  await enter(page);
  await page.getByTestId('briefing-mixed').click();
  await page.getByTestId('briefing-originals').click();
  await page.getByRole('button', { name: /author claim: changed checkout/ }).click();
  const original = page.getByTestId('briefing-original');
  const opener = original.getByRole('button', { name: 'Show code changes for the whole period', exact: true });
  await opener.focus(); await opener.press('Enter');
  await expect(page.getByTestId('briefing-code-heading')).toBeVisible();
  const close = page.getByRole('button', { name: 'Close code changes', exact: true });
  await close.focus(); await close.press('Enter');
  await expect(original).toBeVisible();
  await expect(opener).toBeFocused();
});
