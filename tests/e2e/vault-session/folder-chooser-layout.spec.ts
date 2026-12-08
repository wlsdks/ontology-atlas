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

test('the chooser stays fixed while its folder list scrolls and every action remains reachable', async ({ page }) => {
  await seedChooser(page, true);
  const measurements = [];
  // The app's minimum window, a desk width and a wide display;
  // English only at the floor where its longer labels bind.
  for (const [locale, sizes] of [['ko', [[1040, 720], [1512, 900], [2560, 1440]]], ['en', [[1040, 720]]]] as const) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.goto(`/${locale}/?guides=off`);
      await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
      await expect(page.getByTestId('recent-vault-notice-unknown')).toHaveCount(1);
      await page.evaluate(() => document.fonts.ready);
      const list = page.getByTestId('recent-vault-list');
      const geometry = await list.evaluate(el => ({
        listHeight: el.clientHeight, scrollHeight: el.scrollHeight,
        listWidth: el.clientWidth, scrollWidth: el.scrollWidth,
        pageWidth: document.querySelector('main')!.clientWidth,
        pageScrollWidth: document.querySelector('main')!.scrollWidth,
        pageHeight: document.querySelector('main')!.clientHeight,
        pageScrollHeight: document.querySelector('main')!.scrollHeight,
      }));
      expect(geometry.pageScrollHeight - geometry.pageHeight, 'the page must stay fixed; only the folder list may scroll').toBeLessThanOrEqual(1);
      expect(geometry.listHeight, 'the folder list must keep a usable viewport').toBeGreaterThan(80);
      expect(geometry.scrollWidth - geometry.listWidth).toBeLessThanOrEqual(1);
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
      const scrollEnd = await page.locator('main').evaluate(el => {
        el.scrollTop = el.scrollHeight;
        const bottom = el.lastElementChild!.getBoundingClientRect().bottom;
        const tab = document.querySelector('[data-tabbar=primary]');
        const tabRect = tab?.getBoundingClientRect();
        return (tabRect && tabRect.height > 0 ? tabRect.top : el.getBoundingClientRect().bottom) - bottom;
      });
      expect(scrollEnd).toBeGreaterThanOrEqual(0);
      // New leads to the New steps in place and Back returns to the list, with every kind on screen.
      await page.getByTestId('first-run-new-folder').scrollIntoViewIfNeeded();
      await page.getByTestId('first-run-new-folder').click();
      await expect(page.getByTestId('new-folder-steps')).toHaveAttribute('data-step', 'kind');
      for (const kind of ['first-run-code-project', 'first-run-organization', 'first-run-empty']) {
        const box = await page.getByTestId(kind).boundingBox();
        expect(box, `${kind} at ${locale} ${width}`).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(box!.y + box!.height).toBeLessThanOrEqual(height);
      }
      await page.getByTestId('first-run-shape-back').click();
      await expect(page.getByTestId('first-run-new-folder')).toBeFocused();
      await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
      await list.evaluate(el => { el.scrollTop = 0; });
      measurements.push({ locale, width, height, ...geometry, scrollEnd });
    }
  }
  expect(measurements.some(row => row.scrollHeight > row.listHeight + 1), 'the fixture must exercise actual internal scrolling').toBe(true);
});

test('the New steps are accessible and can be left without opening a folder', async ({ page }) => {
  await seedChooser(page);
  await page.goto('/ko/?guides=off');
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await page.getByTestId('first-run-new-folder').click();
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
  expect(settledEvidence, `the New steps did not settle: ${JSON.stringify(settledEvidence)}`).toMatchObject({ runningFiniteAnimations: [] });
  await page.addScriptTag({ path: AXE_PATH });
  const result = await page.evaluate(async () => {
    return (window as unknown as { axe: { run: (context: string, options: unknown) => Promise<{ violations: unknown[]; passes: unknown[] }> } }).axe.run('main', {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    });
  });
  expect(result.passes.length).toBeGreaterThan(10);
  expect(result.violations, 'axe measured the settled location step').toEqual([]);
  // Holds is a choice, not a commit: only a location row writes.
  await page.getByTestId('first-run-shape-wiki').click();
  await expect(page.getByTestId('first-run-shape-wiki')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('first-run-shape-back').click();
  await expect(page.getByTestId('new-folder-steps')).toHaveAttribute('data-step', 'kind');
  await page.getByTestId('first-run-shape-back').click();
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await expect(page.getByTestId('first-run-new-folder')).toBeFocused();
});


test('keyboard reaches every New step and returns focus without writing', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: String(test.info().project.use.baseURL), reducedMotion: 'reduce', viewport: { width: 1512, height: 900 } });
  const page = await context.newPage();
  await seedChooser(page);
  await page.goto('/ko/?guides=off');
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await page.getByTestId('first-run-open').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-new-folder')).toBeFocused();
  await page.keyboard.press('Enter');
  const steps = page.getByTestId('new-folder-steps');
  await expect(steps).toBeFocused();
  // Back, then the three kinds in order, Code first.
  for (const id of ['first-run-shape-back', 'first-run-code-project', 'first-run-organization', 'first-run-empty']) {
    await page.keyboard.press('Tab');
    await expect(page.getByTestId(id)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(steps).toHaveAttribute('data-step', 'where');
  await expect(steps).toBeFocused();
  // Back, the Holds group as one stop, then the two location rows.
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-shape-back')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-shape-map')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-just-start')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('first-run-create')).toBeFocused();
  await page.getByTestId('first-run-shape-back').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('first-run-empty')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('first-run-shape-back')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('first-run-new-folder')).toBeFocused();
  await expect(page.getByTestId('recent-vault-row')).toHaveCount(5);
  await context.close();
});
