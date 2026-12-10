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

/** A project of nine domains holding 600 capabilities, more than the summary draws. */
function largeVault(): MapSummaryDoc[] {
  const sizes = [130, 96, 84, 70, 66, 58, 40, 34, 18];
  const docs: MapSummaryDoc[] = [{ slug: 'project', frontmatter: { kind: 'project' } }];
  sizes.forEach((size, d) => {
    docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: 'domain' } });
    for (let m = 0; m < size; m++) docs.push({ slug: `capabilities/d${d}-${m}`, frontmatter: { kind: 'capability', domain: `domains/d${d}` } });
  });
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
  // The old map leaves while the new one arrives: one arriving, and at most two leaving (a picture
  // the load swapped out may still be finishing its own exit on a busy machine).
  expect(await page.locator('[data-testid="door-scene"] [data-scene-layer]:not(.motion-door-stage-layer-out)').count()).toBe(1);
  expect(await page.locator('[data-testid="door-scene"] .motion-door-stage-layer-out').count()).toBeLessThanOrEqual(2);
  await expect(page.locator('[data-testid="door-scene"] .motion-door-stage-layer-out')).toHaveCount(0);

  // No picture yet: a quiet placeholder and its note, never an error.
  await page.getByTestId('recent-vault-open').nth(2).focus();
  await expect(stage).toHaveAttribute('data-stage-state', 'placeholder');
  await expect(stage.locator('[role="alert"]')).toHaveCount(0);
});

test('the stage fills its pane with a large map, every domain drawn, and says how much of it is drawn; namesakes keep what tells them apart', async ({ page }) => {
  const docs = largeVault();
  // Two folders of one name under a long shared place: the part that differs must stay whole.
  const shared = '/Users/probe/Documents/clients/northwind-holdings/engagements/2026';
  const namesakes = [`${shared}/claims-west/shop`, `${shared}/claims-east/shop`];
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: { [namesakes[0]]: {}, [namesakes[1]]: {} } });
  await seedKnownDesktopFolders(page, [
    { path: namesakes[0], hoursAgo: 1, kind: 'code', counts: { documents: docs.length, concepts: docs.length }, mapSummary: summarizeVaultMap(docs) },
    { path: namesakes[1], hoursAgo: 5, kind: 'code', counts: { documents: 30, concepts: 30 }, mapSummary: summarizeVaultMap(vault(2)) },
  ]);
  for (const [width, height] of [[1040, 720], [2560, 1440]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/en/?guides=off');
    await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'map');
    await expect(page.getByTestId('door-stage-footnote')).toHaveText(`200 of ${docs.length} drawn`);
    const layer = page.locator('[data-testid="door-scene"] [data-scene-layer]:not(.motion-door-stage-layer-out)');
    // One island per domain, each with members of its own.
    await expect(layer.locator('[data-island^="island-"]')).toHaveCount(9);
    for (const island of await layer.locator('[data-island^="island-"]').all()) expect(await island.locator('.door-island-member-in').count()).toBeGreaterThan(0);
    const scene = await page.getByTestId('door-scene').boundingBox();
    // Measured once the islands have travelled out of the hub.
    const heightShare = () =>
      layer.locator('[data-island] > g > circle').evaluateAll((discs, sceneHeight) => {
        const boxes = discs.map((disc) => disc.getBoundingClientRect());
        return (Math.max(...boxes.map((box) => box.bottom)) - Math.min(...boxes.map((box) => box.top))) / sceneHeight;
      }, scene!.height);
    await expect.poll(heightShare, { message: `the map's height share at ${width}` }).toBeGreaterThan(0.6);
    // The hub stands at the stage's centre, where every other picture puts it.
    const hub = (await layer.locator('.door-island-hub').boundingBox())!;
    expect(Math.abs(hub.x + hub.width / 2 - (scene!.x + scene!.width / 2))).toBeLessThan(2);
    const differing = page.getByTestId('recent-vault-place-differing');
    await expect(differing).toHaveText(['claims-west', 'claims-east']);
    for (const part of await differing.all()) {
      const fit = await part.evaluate((element) => {
        const line = element.parentElement!.getBoundingClientRect();
        const own = element.getBoundingClientRect();
        return { whole: element.scrollWidth <= element.clientWidth + 1, inside: own.left >= line.left - 1 && own.right <= line.right + 1 };
      });
      expect(fit, `the differing part at ${width}`).toEqual({ whole: true, inside: true });
    }
  }
});

test('a true first run builds one of the example maps, captioned as one, the starters first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 832 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'example');
  await expect(page.getByTestId('door-stage')).toContainText('Example');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-example-id', /^(sales-pipeline|fde-logistics|admin-console|match-server|shop-logistics)$/);
  expect(await page.locator('[data-testid="door-scene"] [data-scene-mark]').count()).toBeGreaterThan(20);
  const starters = await page.getByTestId('door-starters').boundingBox();
  const browse = await page.getByTestId('first-run-open').boundingBox();
  expect(starters!.y).toBeLessThan(browse!.y);
});

test('a new launch never draws the example the last launch drew', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  let previous: string | null = null;
  for (let launch = 0; launch < 4; launch += 1) {
    if (launch === 0) await page.goto('/en/?guides=off');
    else await page.reload();
    const stage = page.getByTestId('door-stage');
    await expect(stage).toHaveAttribute('data-example-id', /.+/);
    const shown = await stage.getAttribute('data-example-id');
    expect(shown).not.toBe(previous);
    previous = shown;
  }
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
  // Only the one-shot crossfade of what arrives and what leaves may run; nothing travels and nothing loops.
  const names = await stage.evaluate((element) => element.getAnimations({ subtree: true }).map((animation) => (animation as CSSAnimation).animationName));
  expect(names.filter((name) => name !== 'panelCrossfadeIn' && name !== 'motionDoorStageFadeOut')).toEqual([]);
  await expect(stage.locator('[data-scene-layer]:not(.motion-door-stage-layer-out) .door-island-in').first()).toBeAttached();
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
