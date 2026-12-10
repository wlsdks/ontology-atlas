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
async function lengthenRepository(page: Page) {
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
  }, LONG_REPOSITORY);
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
      inBar: bar.contains(meta),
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
