import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { gotoOriginals, installBriefingRuntime, openChangesFromRail, setBriefingMode } from './change-briefing-fixture';
import { waitFrames } from '../settle';

/*
 * The Changes page's file workspace where only a laid-out page can answer: container widths, list
 * scroll positions, the title bar over a scrolled page and the settled stage. What the page does on
 * a press, a read or a return is proven in jsdom beside it (`src/views/change-briefing/ui/page/`).
 */

async function capture(page: Page, name: string) {
  if (!process.env.ATLAS_FILES_WORKSPACE_PROOF) return;
  mkdirSync(process.env.ATLAS_FILES_WORKSPACE_PROOF, { recursive: true });
  await page.screenshot({ path: `${process.env.ATLAS_FILES_WORKSPACE_PROOF}/${name}.png` });
}

async function openFiles(page: Page, width: number) {
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await gotoOriginals(page, '/en/changes/?guides=off');
  await page.setViewportSize({ width, height: 900 });
  await page.getByTestId('briefing-source-browser').click();
  await expect(page.getByTestId('briefing-ready')).toBeVisible();
}

test('restores an expanded file list and scroll position after leaving a group', async ({ page }) => {
  await openFiles(page, 1440);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  const group = page.getByTestId('briefing-area-mcp');
  await group.click();
  const list = page.getByTestId('briefing-file-list');
  await list.getByRole('button', { name: 'Show 21 more files', exact: true }).click();
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const before = await list.evaluate(element => element.scrollTop);
  await page.getByRole('button', { name: 'Back to list', exact: true }).click();
  await expect(group).toBeFocused();
  await group.click();
  await expect(page.getByRole('button', { name: 'Show diff: mcp/src/tool-60.ts', exact: true })).toBeVisible();
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(before);
});

test('restores the file list after visiting the map and returning', async ({ page }) => {
  await openFiles(page, 1440);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-area-mcp').click();
  const list = page.getByTestId('briefing-file-list');
  await list.getByRole('button', { name: 'Show 21 more files', exact: true }).click();
  await list.evaluate(element => { element.scrollTop = element.scrollHeight; });
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  const before = await list.evaluate(element => element.scrollTop);
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/topology/);
  await openChangesFromRail(page);
  await expect(list).toBeVisible();
  await expect.poll(() => list.evaluate(element => element.scrollTop)).toBe(before);
});

test('shows a single pane at narrow width and returns to the same filtered row', async ({ page }) => {
  await openFiles(page, 390);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  const search = page.getByRole('searchbox', { name: 'Find a changed file', exact: true });
  await search.fill('service');
  const row = page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true });
  await row.click();
  await expect(page.getByTestId('briefing-file-list')).toBeHidden();
  await expect(page.getByTestId('briefing-patch')).toBeVisible();
  await capture(page, 'narrow-file');
  await page.getByRole('button', { name: 'Back to files', exact: true }).click();
  await expect(search).toHaveValue('service');
  await expect(row).toBeFocused();
});

test('keeps keyboard focus visible when the file workspace changes width', async ({ page }) => {
  await openFiles(page, 1440);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  const row = page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true });
  await row.click();
  // An opened diff takes focus on the next frame, so a focus placed before then would be taken back.
  await expect(page.locator(':focus').filter({ has: page.getByTestId('briefing-patch') })).toHaveCount(1);
  const search = page.getByRole('searchbox', { name: 'Find a changed file', exact: true });
  await search.focus();
  await page.setViewportSize({ width: 800, height: 900 });
  const backToFiles = page.getByRole('button', { name: 'Back to files', exact: true });
  await expect(backToFiles).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(row).toBeFocused();
  await row.focus();
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(backToFiles).toBeFocused();
});

test('returns focus to search when no filtered file row remains', async ({ page }) => {
  await openFiles(page, 1440);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Find a changed file', exact: true });
  await search.fill('no-such-file');
  await page.setViewportSize({ width: 800, height: 900 });
  await page.getByRole('button', { name: 'Back to files', exact: true }).click();
  await expect(search).toBeFocused();
});

test('moves focus out of the comparison when the file list becomes the only pane', async ({ page }) => {
  await openFiles(page, 800);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-area-mcp').click();
  const row = page.getByRole('button', { name: 'Show diff: mcp/src/tool-1.ts', exact: true });
  await row.click();
  await page.getByRole('button', { name: 'Back to files', exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  // The page learns its width when it draws: narrowed again before that, it never had two panes.
  await waitFrames(page);
  await page.getByRole('button', { name: 'Next file', exact: true }).focus();
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(row).toBeFocused();
});

test('shows the active search while reading one pane at 200% text size', async ({ page }) => {
  await openFiles(page, 1440);
  await page.getByTestId('briefing-group-capabilities/checkout').click();
  const search = page.getByRole('searchbox', { name: 'Find a changed file', exact: true });
  await search.fill('service');
  await page.getByRole('button', { name: 'Show diff: src/features/checkout/service.ts', exact: true }).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await expect(search).toBeHidden();
  await expect(page.getByTestId('briefing-reading-header')).toContainText('Search: service');
  await expect(page.getByRole('button', { name: 'Back to files', exact: true })).toBeVisible();
});

test('keeps the file list shorter than the smallest window while finding a late file', async ({ page }) => {
  await openFiles(page, 1040);
  await page.setViewportSize({ width: 1040, height: 720 });
  await setBriefingMode(page, 'long');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-area-mcp').click();
  const list = page.getByTestId('briefing-file-list');
  const size = await list.evaluate(element => ({ height: element.clientHeight, content: element.scrollHeight }));
  expect(size.height).toBeLessThan(720 / 2);
  expect(size.content).toBeGreaterThan(size.height);
  await page.getByRole('searchbox', { name: 'Find a changed file', exact: true }).fill('TOOL-60');
  await expect(page.getByRole('button', { name: 'Show diff: mcp/src/tool-60.ts', exact: true })).toBeVisible();
});

test('keeps the window title bar in place while a long change list scrolls under it', async ({ page }) => {
  await openFiles(page, 1440);
  await setBriefingMode(page, 'many');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-group-unmapped').click();
  const main = page.locator('#main');
  await main.evaluate((node) => node.scrollTo(0, node.scrollHeight));
  await expect.poll(() => main.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(page.locator('[data-page-header-row]')).toBeInViewport({ ratio: 1 });
});

test('draws the prerendered stage settled as soon as reduced motion is known', async ({ page }) => {
  await installBriefingRuntime(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/changes/?guides=off');
  const faintestMarkOpacity = await page.waitForFunction(() => {
    const stage = document.querySelector('[data-testid="briefing-stage"][data-reduced-motion="true"]');
    const plate = stage?.querySelector('[data-testid="preview-stage"][data-resting="true"] figure[data-preview-run="still"]');
    if (!stage || !plate) return null;
    return { value: Math.min(...[stage, plate].map(mark => Number(getComputedStyle(mark).opacity))) };
  }, undefined, { polling: 'raf' });
  expect((await faintestMarkOpacity.jsonValue())?.value).toBe(1);
});
