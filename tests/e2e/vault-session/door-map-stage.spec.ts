import { expect, test, type Page } from '@playwright/test';
import { holdDesktopReads, installDesktopRailRuntime, seedKnownDesktopFolders, storefrontFiles } from '../desktop-rail-arrival-harness';
import { summarizeVaultMap, type MapSummaryDoc } from '../../../src/shared/lib/vault-folder/map-summary/map-summary';

/** A project with `domains` domains, each holding two capabilities of one element. */
function vault(domains: number): MapSummaryDoc[] {
  const docs: MapSummaryDoc[] = [{ slug: 'project', frontmatter: { kind: 'project', domains: Array.from({ length: domains }, (_, d) => `domains/d${d}`) } }];
  for (let d = 0; d < domains; d++) {
    const capabilities = [`capabilities/d${d}-a`, `capabilities/d${d}-b`];
    docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: 'domain', capabilities } });
    for (const capability of capabilities) {
      docs.push({ slug: capability, frontmatter: { kind: 'capability', elements: [`elements/${capability.slice(13)}`] } });
      docs.push({ slug: `elements/${capability.slice(13)}`, frontmatter: { kind: 'element' } });
    }
  }
  return docs;
}

const PATHS = ['/Users/probe/shop', '/Users/probe/claims', '/Users/probe/notes'];

async function seedThree(page: Page) {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(PATHS.map((path) => [path, {}])) });
  const shop = vault(4);
  const claims = vault(2);
  await seedKnownDesktopFolders(page, [
    { path: PATHS[0], hoursAgo: 1, kind: 'code', counts: { documents: shop.length + 3, concepts: shop.length }, mapSummary: summarizeVaultMap(shop) },
    { path: PATHS[1], hoursAgo: 5, kind: 'fde', counts: { documents: claims.length, concepts: claims.length }, mapSummary: summarizeVaultMap(claims) },
    // An older record, counted before the door kept a map picture.
    { path: PATHS[2], hoursAgo: 30, counts: { documents: 40, concepts: 12 } },
  ]);
}

async function legendTotal(page: Page) {
  const counts = await page.getByTestId('door-stage-legend').locator('li b').allTextContents();
  return counts.reduce((sum, count) => sum + Number(count), 0);
}

test('the stage draws the folder the list points at, its legend adding up to its concepts', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 832 });
  await seedThree(page);
  await page.goto('/en/?guides=off');
  const stage = page.getByTestId('door-stage');
  await expect(stage).toHaveAttribute('data-stage-folder', PATHS[0]);
  await expect(stage).toHaveAttribute('data-stage-state', 'map');
  expect(await legendTotal(page)).toBe(vault(4).length);

  await page.getByTestId('recent-vault-open').nth(1).hover();
  await expect(stage).toHaveAttribute('data-stage-folder', PATHS[1]);
  expect(await legendTotal(page)).toBe(vault(2).length);
  // The old map leaves while the new one arrives: never more than one of each.
  expect(await page.locator('[data-testid="door-scene"] [data-scene-layer]').count()).toBeLessThanOrEqual(2);
  await expect(page.locator('[data-testid="door-scene"] .motion-door-stage-layer-out')).toHaveCount(0);

  // No picture yet: a quiet placeholder and its note, never an error.
  await page.getByTestId('recent-vault-open').nth(2).focus();
  await expect(stage).toHaveAttribute('data-stage-state', 'placeholder');
  await expect(stage.locator('[role="alert"]')).toHaveCount(0);
});

test('the stage fills its pane with the map it draws, from the smallest window to a wide one', async ({ page }) => {
  await seedThree(page);
  for (const [width, height] of [[1040, 720], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/en/?guides=off');
    await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'map');
    const scene = await page.getByTestId('door-scene').boundingBox();
    // Measured once the map has gathered out of its hub.
    const heightShare = () =>
      page.locator('[data-testid="door-scene"] [data-scene-layer]:not(.motion-door-stage-layer-out) [data-scene-mark]').evaluateAll((marks, sceneHeight) => {
        const boxes = marks.map((mark) => mark.getBoundingClientRect());
        return (Math.max(...boxes.map((box) => box.bottom)) - Math.min(...boxes.map((box) => box.top))) / sceneHeight;
      }, scene!.height);
    await expect.poll(heightShare, { message: `the map's height share at ${width}` }).toBeGreaterThan(0.6);
  }
});

test('a true first run builds an example map, captioned as one, the starters first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 832 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'example');
  await expect(page.getByTestId('door-stage')).toContainText('Example');
  expect(await page.locator('[data-testid="door-scene"] [data-scene-mark]').count()).toBeGreaterThan(30);
  const starters = await page.getByTestId('door-starters').boundingBox();
  const browse = await page.getByTestId('first-run-open').boundingBox();
  expect(starters!.y).toBeLessThan(browse!.y);
});

test('under reduced motion the stage is a finished still frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 832 });
  await seedThree(page);
  await page.goto('/en/?guides=off');
  const stage = page.getByTestId('door-scene');
  await expect(stage).toHaveAttribute('data-reading-motion', 'still');
  await page.getByTestId('recent-vault-open').nth(1).hover();
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-folder', PATHS[1]);
  // Only the one-shot fade of what arrived may run; nothing travels and nothing loops.
  const names = await stage.evaluate((element) => element.getAnimations({ subtree: true }).map((animation) => (animation as CSSAnimation).animationName));
  expect(names.filter((name) => name !== 'panelCrossfadeIn')).toEqual([]);
  await expect.poll(() => stage.evaluate((element) => element.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length)).toBe(0);
  await expect(stage.locator('.motion-door-stage-layer-out')).toHaveCount(0);
});

test('an opening folder replaces the door, its stage at rest, with the waiting state', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.goto('/en/?guides=off');
  const stage = page.getByTestId('door-stage');
  await expect(stage).toBeVisible();
  const previousStage = await stage.elementHandle();
  // The picked folder's documents never arrive, so it stays opening.
  await holdDesktopReads(page, Object.keys(storefrontFiles()));
  await page.getByTestId('first-run-open').click();
  await expect(stage).toHaveCount(0);
  await expect(page.locator('[role="status"][data-wait-stage]')).toBeVisible();
  expect(await previousStage!.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
});
