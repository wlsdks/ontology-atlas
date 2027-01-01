import { expect, test, type Page } from '@playwright/test';
import { holdDesktopReads, installDesktopRailRuntime, releaseDesktopReads, seedKnownDesktopFolders, storefrontFiles } from '../desktop-rail-arrival-harness';
import { readListedFolder } from '../../../scripts/design/look/open-folder-program.mjs';
import { buildMarkdown } from '../../../scripts/lib/frontmatter-codec.mjs';

test.use({ contextOptions: { reducedMotion: 'no-preference' } });

/** A project with `domains` domains, each holding two capabilities of one element. */
function vault(domains: number) {
  const note = (slug: string, frontmatter: Record<string, unknown>) => ({ relativePath: `${slug}.md`, mtimeMs: 1, content: buildMarkdown({ frontmatter, body: '' }) });
  const notes = [note('project', { kind: 'project', domains: Array.from({ length: domains }, (_, d) => `domains/d${d}`) })];
  for (let d = 0; d < domains; d++) {
    const capabilities = [`capabilities/d${d}-a`, `capabilities/d${d}-b`];
    notes.push(note(`domains/d${d}`, { title: `Domain ${d}`, kind: 'domain', capabilities }));
    for (const capability of capabilities) {
      notes.push(note(capability, { kind: 'capability', elements: [`elements/${capability.slice(13)}`] }));
      notes.push(note(`elements/${capability.slice(13)}`, { kind: 'element' }));
    }
  }
  return notes;
}

const PATHS = ['/Users/probe/shop', '/Users/probe/claims', '/Users/probe/notes'];

async function seedThree(page: Page) {
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: Object.fromEntries(PATHS.map((path) => [path, {}])),
    // The app reads a listed folder without a picture by itself; held, the last one stays without.
    holdReadsUntilReleased: [PATHS[2]!],
  });
  const shop = vault(4);
  const claims = vault(2);
  await seedKnownDesktopFolders(page, [
    { path: PATHS[0], hoursAgo: 1, kind: 'code', counts: { documents: shop.length + 3, concepts: shop.length }, mapSummary: (await readListedFolder(shop)).mapSummary },
    { path: PATHS[1], hoursAgo: 5, kind: 'code', counts: { documents: claims.length, concepts: claims.length }, mapSummary: (await readListedFolder(claims)).mapSummary },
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
  // The first picture may still be replacing the waiting one; one hover is counted from rest.
  await expect(page.locator('[data-testid="door-scene"] [data-scene-layer]')).toHaveCount(1);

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

test('an organization folder counts its jobs, then names them once the older record is read, for good', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 832 });
  const cafe = '/Users/probe/cafe';
  const job = (title: string) => buildMarkdown({ frontmatter: { type: 'rules', title }, body: '' });
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    // Beside a second folder, since one known alone opens by itself.
    folders: { [PATHS[0]!]: {}, [cafe]: { 'organization/rules/a.md': job('Weekly stock report'), 'organization/rules/b.md': job('Booking replies') } },
    holdReadsUntilReleased: [cafe],
  });
  await seedKnownDesktopFolders(page, [
    { path: cafe, kind: 'fde', counts: { documents: 2, concepts: 0, organizationDocuments: 0, taughtJobs: 2, sources: 0 }, mapSummary: (await readListedFolder([])).mapSummary },
    { path: PATHS[0]!, hoursAgo: 1, kind: 'code', counts: { documents: 21, concepts: 21 }, mapSummary: (await readListedFolder(vault(4))).mapSummary },
  ]);
  await page.goto('/en/?guides=off');
  const names = page.locator('[data-scene-layer]:not([data-leaving]) [data-scene-label]');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'organization');
  await expect(names).toHaveText(['2 taught jobs']);

  await releaseDesktopReads(page);
  await expect(names).toHaveText(['Booking replies', 'Weekly stock report']);
  await expect(page.getByTestId('recent-vault-count')).toHaveText(['2jobs', '21concepts']);

  // Read once: the folder is held again, and its names come from the record.
  await page.reload();
  await expect(names).toHaveText(['Booking replies', 'Weekly stock report']);
});

test('a true first run builds one of the example maps, captioned as one, opening a folder first', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 832 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-state', 'example');
  await expect(page.getByTestId('door-stage')).toContainText('Example');
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-example-id', /^(sales-pipeline|fde-logistics|admin-console|match-server|shop-logistics)$/);
  expect(await page.locator('[data-testid="door-scene"] [data-scene-mark]').count()).toBeGreaterThan(20);
  const starters = await page.getByTestId('door-starters').boundingBox();
  const browse = await page.getByTestId('first-run-open').boundingBox();
  expect(browse!.y).toBeLessThan(starters!.y);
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
