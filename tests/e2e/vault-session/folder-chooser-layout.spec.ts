import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, seedKnownDesktopFolders } from '../desktop-rail-arrival-harness';
import { waitForAnimationsDone } from '../settle';
import { AXE_PATH } from "../axe-source-path";

// The installed app's content security policy refuses the inline axe script this spec injects.
test.use({ bypassCSP: true });

test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: 'reduce' }); });

async function seedChooser(page: Page, longNames = false) {
  const names = ['current-project', 'unavailable-project', 'another-project', 'long-project-name-with-a-distinct-ending-one', 'long-project-name-with-a-distinct-ending-two']
    .map(name => longNames ? `${name}${' workspace architecture implementation review and maintenance records with source evidence'.repeat(2)}` : name);
  const paths = names.map(name => `/Users/probe/${name}`);
  // The OS refuses the second folder, so the list names it without hiding it as a vanished one.
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: Object.fromEntries(paths.map(path => [path, {}])),
    ungrantedFolders: [paths[1]],
  });
  await seedKnownDesktopFolders(page, paths.map((path, index) => ({ path, hoursAgo: index, counts: { documents: 12, concepts: 7 } })));
}

test('the door holds still while its pane scrolls, and every action remains reachable', async ({ page }) => {
  await seedChooser(page, true);
  const measurements = [];
  // The app's minimum window, a desk width and a wide display;
  // English only at the floor where its longer labels bind.
  for (const [locale, sizes] of [['ko', [[1040, 720], [1512, 900], [2560, 1440]]], ['en', [[1040, 720]]]] as const) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${locale}/?guides=off`);
      await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
      await expect(page.getByTestId('recent-vault-state-mark')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      const pane = page.getByTestId('door-pane');
      const geometry = await pane.evaluate(el => ({
        paneHeight: el.clientHeight, paneScrollHeight: el.scrollHeight,
        paneWidth: el.clientWidth, paneScrollWidth: el.scrollWidth,
        pageWidth: document.querySelector('main')!.clientWidth,
        pageScrollWidth: document.querySelector('main')!.scrollWidth,
        pageHeight: document.querySelector('main')!.clientHeight,
        pageScrollHeight: document.querySelector('main')!.scrollHeight,
      }));
      expect(geometry.pageScrollHeight - geometry.pageHeight, 'the door must stay fixed; only its pane may scroll').toBeLessThanOrEqual(1);
      expect(geometry.paneScrollWidth - geometry.paneWidth).toBeLessThanOrEqual(1);
      expect(geometry.pageScrollWidth - geometry.pageWidth).toBeLessThanOrEqual(1);
      await expect(page.getByTestId('recent-vault-name')).toHaveCount(5);
      for (const name of await page.getByTestId('recent-vault-name').all()) {
        expect(await name.evaluate(el => ({ clipped: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1, ellipsis: getComputedStyle(el).textOverflow }))).toEqual({ clipped: false, ellipsis: 'clip' });
      }
      const controls = page.locator('main button:visible');
      expect(await controls.count()).toBeGreaterThan(5);
      for (const control of await controls.all()) {
        await control.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect.poll(() => control.evaluate(el => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
        }), { message: `unreachable control at ${locale} ${width}: ${await control.getAttribute('aria-label')}` }).toBe(true);
      }
      const scrollEnd = await pane.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom;
      });
      expect(scrollEnd).toBeGreaterThanOrEqual(0);
      // A starter asks where in place, every location on screen, and Back returns to its card.
      await page.getByTestId('first-run-empty').scrollIntoViewIfNeeded();
      await page.getByTestId('first-run-empty').click();
      await expect(page.getByTestId('new-folder-steps')).toHaveAttribute('data-step', 'where');
      for (const id of ['first-run-shape-back', 'new-folder-name', 'first-run-just-start', 'first-run-create', 'new-folder-create']) {
        const target = page.getByTestId(id);
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        expect(box, `${id} at ${locale} ${width}`).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(height);
      }
      await page.getByTestId('first-run-shape-back').click();
      await expect(page.getByTestId('first-run-empty')).toBeFocused();
      await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
      measurements.push({ locale, width, height, ...geometry, scrollEnd });
    }
  }
  expect(measurements.some(row => row.paneScrollHeight > row.paneHeight + 1), 'the fixture must exercise the pane scrolling').toBe(true);
});

test('three known folders, or both of two, stay whole in the smallest window in every language', async ({ browser }) => {
  for (const total of [2, 5]) {
    const context = await browser.newContext({ baseURL: String(test.info().project.use.baseURL), reducedMotion: 'reduce', viewport: { width: 1040, height: 720 } });
    const page = await context.newPage();
    const paths = Array.from({ length: total }, (_, index) => `/Users/probe/project-${index + 1}`);
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(paths.map((path) => [path, {}])) });
    await seedKnownDesktopFolders(page, paths.map((path, index) => ({ path, hoursAgo: index, counts: { documents: 12, concepts: 7 } })));
    for (const locale of ['ko', 'en', 'ja', 'zh']) {
      await page.goto(`/${locale}/?guides=off`);
      const rows = page.getByTestId('recent-vault-row');
      await expect(rows).toHaveCount(total);
      await page.evaluate(() => document.fonts.ready);
      const whole = await rows.evaluateAll((all) => {
        const pane = document.querySelector('[data-testid="door-pane"]')!.getBoundingClientRect();
        const list = all[0].parentElement!.getBoundingClientRect();
        return all.filter((row) => {
          const { top, bottom } = row.getBoundingClientRect();
          return top >= list.top - 1 && bottom <= Math.min(list.bottom, pane.bottom) + 1;
        }).length;
      });
      expect(whole, `${locale} with ${total} folders`).toBeGreaterThanOrEqual(Math.min(3, total));
    }
    await context.close();
  }
});

test('a first run shows Browse whole in the smallest window, at every text size and language', async ({ browser }) => {
  const seen = await Promise.all(['normal', 'large', 'larger'].map(async (textSize) => {
    const context = await browser.newContext({ baseURL: String(test.info().project.use.baseURL), reducedMotion: 'reduce', viewport: { width: 1040, height: 720 } });
    const page = await context.newPage();
    await page.addInitScript((size) => window.localStorage.setItem('atlas.appearance.text-size', size), textSize);
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: {} });
    const covered: string[] = [];
    for (const locale of ['en', 'ko', 'ja', 'zh']) {
      await page.goto(`/${locale}/?guides=off`);
      const browse = page.getByTestId('first-run-open');
      await expect(browse).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const whole = await browse.evaluate((button) => {
        const { left, right, top, bottom } = button.getBoundingClientRect();
        return [top + 2, bottom - 2].every((y) => button.contains(document.elementFromPoint((left + right) / 2, y)));
      });
      if (!whole) covered.push(`${locale} ${textSize}`);
    }
    await context.close();
    return covered;
  }));
  expect(seen.flat()).toEqual([]);
});

test('Show all scrolls inside the list, and nothing under it moves', async ({ browser }) => {
  for (const total of [7, 20]) {
    const context = await browser.newContext({ baseURL: String(test.info().project.use.baseURL), reducedMotion: 'reduce', viewport: { width: 1040, height: 720 } });
    const page = await context.newPage();
    await page.addInitScript(() => window.localStorage.setItem('atlas.appearance.text-size', 'larger'));
    const paths = Array.from({ length: total }, (_, index) => `/Users/probe/work/2026/region-${index % 2 ? 'north' : 'south'}/clients-and-partners/customer-${index + 1}`);
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(paths.map((path) => [path, {}])) });
    await seedKnownDesktopFolders(page, paths.map((path, index) => ({ path, hoursAgo: index, counts: { documents: 12, concepts: 7 } })));
    await page.goto('/en/?guides=off');
    const rows = page.getByTestId('recent-vault-row');
    await expect(rows).toHaveCount(5);
    const showAll = page.getByTestId('recent-vault-show-all');
    await expect(showAll).toHaveText(`Show all (${total})`);
    await page.evaluate(() => document.fonts.ready);
    const under = () => page.evaluate(() => ['recent-vault-show-all', 'first-run-open', 'first-run-code-project', 'first-run-empty'].map((id) => {
      const pane = document.querySelector('[data-testid="door-pane"]')!;
      return Math.round(document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top + pane.scrollTop);
    }));
    const folded = await under();
    await showAll.click();
    await expect(rows).toHaveCount(total);
    await expect(page.getByTestId('recent-vault-open').nth(5)).toBeFocused();
    expect(await under(), `${total} folders`).toEqual(folded);
    await context.close();
  }
});

test('the location step is accessible and can be left without opening a folder', async ({ page }) => {
  await seedChooser(page);
  await page.goto('/ko/?guides=off');
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await page.getByTestId('first-run-empty').click();
  await expect(page.getByTestId('new-folder-steps')).toHaveAttribute('data-step', 'where');
  const main = page.locator('main');
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  await waitForAnimationsDone(main);
  const settledEvidence = await main.evaluate((element) => {
    const runningFiniteAnimations = element.getAnimations({ subtree: true })
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity && animation.playState === 'running')
      .map((animation) => ({ playState: animation.playState, currentTime: animation.currentTime }));
    return { runningFiniteAnimations };
  });
  expect(settledEvidence, `the location step did not settle: ${JSON.stringify(settledEvidence)}`).toMatchObject({ runningFiniteAnimations: [] });
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => {
    return (window as unknown as { axe: { run: (context: string, options: unknown) => Promise<{ violations: unknown[]; passes: unknown[] }> } }).axe.run('main', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    });
  });
  expect(result.passes.length).toBeGreaterThan(10);
  expect(result.violations, 'axe measured the settled location step').toEqual([]);
  // Holds and the location are choices, not commits: only Create writes.
  await page.getByTestId('first-run-shape-wiki').click();
  await expect(page.getByTestId('first-run-shape-wiki')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('first-run-shape-back').click();
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await expect(page.getByTestId('first-run-empty')).toBeFocused();
});

test('keyboard walks the list and the starters and returns focus without writing', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: String(test.info().project.use.baseURL), reducedMotion: 'reduce', viewport: { width: 1512, height: 900 } });
  const page = await context.newPage();
  await seedChooser(page);
  await page.goto('/ko/?guides=off');
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  // The arrows move along the folders that open, and the stage follows the focused one.
  const rows = page.getByTestId('recent-vault-open');
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await expect(page.getByTestId('door-stage')).toHaveAttribute('data-stage-folder', '/Users/probe/unavailable-project');
  // The starters in key order: Code, FDE, then Empty. A card is one stop; its step plays the preview.
  await page.getByTestId('first-run-code-project').focus();
  for (const id of ['first-run-organization', 'first-run-empty']) {
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(id)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  const steps = page.getByTestId('new-folder-steps');
  await expect(steps).toHaveAttribute('data-step', 'where');
  await expect(steps).toBeFocused();
  // Back, the Holds group as one stop, the name, the location group as one stop, then Create.
  for (const id of ['first-run-shape-back', 'first-run-shape-map', 'new-folder-name', 'first-run-just-start', 'new-folder-create']) {
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(id)).toBeFocused();
  }
  await page.getByTestId('first-run-shape-back').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('first-run-empty')).toBeFocused();
  // 2 presses FDE from anywhere on the door; Back lands on its card.
  await page.keyboard.press('2');
  await expect(steps).toHaveAttribute('data-step', 'where');
  await expect(page.getByTestId('first-run-shape-map')).toHaveCount(0);
  await page.getByTestId('first-run-shape-back').click();
  await expect(page.getByTestId('first-run-organization')).toBeFocused();
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await context.close();
});
