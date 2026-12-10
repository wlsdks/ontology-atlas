import { expect, test, type Page } from '@playwright/test';
import { main, openWorkStatus } from '../work-status-bridge';

/**
 * A page header's meta stands on the bar's row while everything fits there at its natural width;
 * past that width it moves to a line directly under the bar. Nothing is hidden and nothing shrinks:
 * the actions stay inside the window and the meta's words stay whole. Workshop's meta, its
 * repository line, carries the long case through a long repository name.
 */

const LONG_REPOSITORY = 'ontology-atlas-workshop-control-tower-integration-repository';

/** Rename the repository the stubbed bridge reads, so the meta runs long. */
async function lengthenRepository(page: Page, repository = LONG_REPOSITORY) {
  await page.addInitScript((name) => {
    let internals: { invoke: (command: string, args?: unknown) => Promise<unknown> } | undefined;
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      get: () => internals,
      set(value: { invoke: (command: string, args?: unknown) => Promise<unknown> }) {
        const invoke = value.invoke.bind(value);
        value.invoke = (command, args) =>
          invoke(command, args).then((answer) => (command === 'work_status_read' ? { ...(answer as object), repository: name } : answer));
        internals = value;
      },
    });
  }, repository);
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
      actionsRight: row.lastElementChild!.getBoundingClientRect().right,
      clipped: clipped.map((element) => element.textContent?.slice(0, 40)),
      text: meta.textContent ?? '',
    };
  });

for (const width of [1040, 1200, 1512]) {
  test(`a long meta keeps every word and the actions in the window (${width})`, async ({ page }) => {
    await lengthenRepository(page);
    await openWorkStatus(page, [main], {}, { width, height: 800, locale: 'ko' });
    await expect(page.locator('[data-page-header-meta]')).toContainText(LONG_REPOSITORY, { timeout: 60_000 });
    // The meta's words arrive inside it; the bar settles within the frame its size changes in.
    await expect.poll(async () => (await headerFacts(page)).rowOverflow, { message: 'the bar row holds its children' }).toBeLessThanOrEqual(0);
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
  await openWorkStatus(page, [main], {}, { width: 1512, height: 900, locale: 'ko' });
  await expect(page.locator('[data-page-header-meta]')).toContainText('repo', { timeout: 60_000 });
  expect((await headerFacts(page)).inBar).toBe(true);
});

test('a meta that moves between the row and the line under it keeps focus and an open hint', async ({ page }) => {
  await lengthenRepository(page);
  await openWorkStatus(page, [main], {}, { width: 1512, height: 800, locale: 'ko' });
  await expect(page.locator('[data-page-header-meta]')).toContainText(LONG_REPOSITORY, { timeout: 60_000 });
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'at 1512 the long meta stands on the row' }).toBe(true);

  // A window resize closes the reads panel by design; the button itself must keep focus.
  const reads = page.getByTestId('work-status-reads-open');
  await reads.focus();
  // Every frame of the move as it is painted: an observer made after the bar's sees each layout once
  // the bar has answered it, and the row never overflows, since the move renders before paint.
  await page.evaluate(() => {
    const overflows: number[] = [];
    (window as unknown as { __rowOverflow: number[] }).__rowOverflow = overflows;
    const row = document.querySelector<HTMLElement>('[data-page-header-row]')!;
    new ResizeObserver(() => overflows.push(row.scrollWidth - row.clientWidth)).observe(row);
  });
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'at 1100 the meta moves under the bar' }).toBe(false);
  const overflows = await page.evaluate(() => (window as unknown as { __rowOverflow: number[] }).__rowOverflow);
  expect(Math.max(...overflows), 'no painted frame shows the row overflowing').toBeLessThanOrEqual(0);
  const focusInMeta = () => page.evaluate(() => Boolean(document.activeElement?.closest('[data-page-header-meta]')));
  expect(await focusInMeta(), 'focus stays on the reads button as the meta moves').toBe(true);
  await expect(reads).toBeFocused();

  // An InfoHint opens on focus: moving back onto the row keeps it focused, so it stays open.
  const hint = page.locator('[data-page-header-meta] [aria-describedby]').last();
  await hint.focus();
  const tooltip = page.locator(`[id="${await hint.getAttribute('aria-describedby')}"]`);
  await expect(tooltip).toBeVisible();
  await page.setViewportSize({ width: 1512, height: 800 });
  await expect.poll(async () => (await headerFacts(page)).inBar, { message: 'back at 1512 the meta returns to the row' }).toBe(true);
  await expect(hint, 'the hint keeps focus').toBeFocused();
  await expect(tooltip, 'the hint stays open').toBeVisible();
});

test('the line under the bar keeps the row gutter the page sets', async ({ page }) => {
  // Wider than the page column, the frame's gutter grows past Work status's own; only a meta this
  // long leaves the row there.
  const repository = Array.from({ length: 4 }, () => LONG_REPOSITORY).join('-');
  await lengthenRepository(page, repository);
  await openWorkStatus(page, [main], {}, { width: 2200, height: 800, locale: 'ko' });
  await expect(page.locator('[data-page-header-meta]')).toContainText(repository, { timeout: 60_000 });
  await expect.poll(async () => (await headerFacts(page)).inBar).toBe(false);
  // Work status sets its row's gutter itself; the line under the bar follows the row.
  const lefts = await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('[data-page-header-row]')!;
    return {
      gutter: row.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(row).paddingLeft),
      meta: document.querySelector('[data-page-header-meta]')!.firstElementChild!.getBoundingClientRect().left,
    };
  });
  expect(Math.abs(lefts.meta - lefts.gutter), 'the meta starts on the row gutter').toBeLessThanOrEqual(0.5);
});
