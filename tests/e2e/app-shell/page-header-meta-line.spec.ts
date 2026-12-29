import { expect, test, type Page } from '@playwright/test';
import { installGitBridge, openGit } from '../git/git-bridge';

/**
 * A page header's meta stands on the bar's row while everything fits there at its natural width;
 * past that width it moves to a line directly under the bar. Nothing is hidden and nothing shrinks:
 * the bar's actions stay inside the window and the meta's words stay whole. The meta of
 * Projects is how many there are; a planted button beside it carries the long case.
 */

const LONG_FACT = 'ontology-atlas-workshop-control-tower-integration-repository, read from its own folder a moment ago';
const meta = (page: Page) => page.locator('[data-page-header-meta]');

/** Opens Projects and stands `fact` beside its own meta, as a page with a longer one would. */
async function openWithMeta(page: Page, fact: string, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await installGitBridge(page);
  await openGit(page);
  await page.goto('/en/projects/');
  await expect(page.getByTestId('project-selector-count')).toBeVisible({ timeout: 60_000 });
  await meta(page).evaluate((element, text) => {
    const planted = document.createElement('button');
    planted.dataset.testid = 'planted-fact';
    planted.style.whiteSpace = 'nowrap';
    planted.textContent = text;
    element.append(planted);
  }, fact);
  await expect(meta(page)).toContainText(fact);
}

const headerFacts = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector('[data-page-header-bar]')!;
    const row = document.querySelector<HTMLElement>('[data-page-header-row]')!;
    const meta = document.querySelector<HTMLElement>('[data-page-header-meta]')!;
    const metaBox = meta.getBoundingClientRect();
    const clipped = [meta, ...meta.querySelectorAll<HTMLElement>('*')].filter(
      (element) => element.getClientRects().length > 0 && element.scrollWidth > element.clientWidth + 1 && getComputedStyle(element).overflowX !== 'visible',
    );
    return {
      // The meta is one element in both places: on the row it stands inside the bar's box.
      inBar: metaBox.bottom <= bar.getBoundingClientRect().bottom,
      metaTop: metaBox.top,
      metaRight: metaBox.right,
      barBottom: bar.getBoundingClientRect().bottom,
      rowOverflow: row.scrollWidth - row.clientWidth,
      actionsRight: document.querySelector('[data-page-header-end]')!.getBoundingClientRect().right,
      clipped: clipped.map((element) => element.textContent?.slice(0, 40)),
      text: meta.textContent ?? '',
    };
  });

for (const width of [1040, 1200, 1512]) {
  test(`a long meta keeps every word and the actions in the window (${width})`, async ({ page }) => {
    await openWithMeta(page, LONG_FACT, width);
    // The meta's words arrive inside it; the bar settles within the frame its size changes in.
    // The row clips nothing before that frame either, so it is the actions that say the bar has settled.
    await expect.poll(async () => (await headerFacts(page)).actionsRight, { message: 'the actions stay inside the window' }).toBeLessThanOrEqual(width);
    const facts = await headerFacts(page);
    expect(facts.rowOverflow, 'the bar row holds its children').toBeLessThanOrEqual(0);
    expect(facts.actionsRight, 'the actions stay inside the window').toBeLessThanOrEqual(width);
    expect(facts.metaRight, 'the meta stays inside the window').toBeLessThanOrEqual(width);
    expect(facts.clipped, 'no part of the meta is cut').toEqual([]);
    if (width === 1040) expect(facts.inBar, 'at the floor the meta leaves the bar').toBe(false);
    if (!facts.inBar) expect(Math.abs(facts.metaTop - facts.barBottom), 'directly under the bar').toBeLessThanOrEqual(12);
  });
}

test('a short meta stays on the bar row', async ({ page }) => {
  await openWithMeta(page, 'repo', 1512);
  expect((await headerFacts(page)).inBar).toBe(true);
});

test('a meta that moves between the row and the line under it keeps the keyboard in it', async ({ page }) => {
  await openWithMeta(page, LONG_FACT, 1512);
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'at 1512 the long meta stands on the row' }).toBe(true);

  const button = meta(page).getByTestId('planted-fact');
  await button.focus();
  // Every frame of the move as it is painted: an observer made after the bar's sees each layout once
  // the bar has answered it, and the row never overflows, since the move renders before paint.
  await page.evaluate(() => {
    const overflows: number[] = [];
    (window as unknown as { __rowOverflow: number[] }).__rowOverflow = overflows;
    const row = document.querySelector<HTMLElement>('[data-page-header-row]')!;
    new ResizeObserver(() => overflows.push(row.scrollWidth - row.clientWidth)).observe(row);
  });
  await page.setViewportSize({ width: 1040, height: 800 });
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'at 1040 the meta moves under the bar' }).toBe(false);
  const overflows = await page.evaluate(() => (window as unknown as { __rowOverflow: number[] }).__rowOverflow);
  expect(Math.max(...overflows), 'no painted frame shows the row overflowing').toBeLessThanOrEqual(0);
  await expect(button, 'focus stays on the button as the meta moves').toBeFocused();
  await page.setViewportSize({ width: 1512, height: 800 });
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'back at 1512 the meta returns to the row' }).toBe(true);
  await expect(button).toBeFocused();
});

test('the line under the bar starts under the page’s name', async ({ page }) => {
  await openWithMeta(page, Array.from({ length: 4 }, () => LONG_FACT).join(', '), 2200);
  await expect.poll(async () => (await headerFacts(page)).inBar).toBe(false);
  const lefts = await page.evaluate(() => {
    return {
      name: document.querySelector('[data-page-title]')!.getBoundingClientRect().left,
      meta: document.querySelector('[data-page-header-meta]')!.firstElementChild!.getBoundingClientRect().left,
    };
  });
  expect(Math.abs(lefts.meta - lefts.name), 'the fact starts under the name').toBeLessThanOrEqual(1);
});
