import { expect, test, type Page } from '@playwright/test';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { installBriefingRuntime, startInBriefingMode } from './change-briefing-fixture';

/*
 * Groups, kinds, notable changes, the timeline's ticks, the latest day with changes and the partial
 * count are proven beside their models in `src/views/change-briefing/model/`; a late read that cannot
 * replace the period shown in `use-briefing.test.ts`.
 */
const GIT_READS = new Set(['git_change_briefing', 'git_source_briefing', 'git_briefing_repositories']);

async function open(page: Page, mode: string, locale = 'en') {
  await startInBriefingMode(page, mode);
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await page.goto(`/${locale}/changes/?guides=off`);
}
async function calls(page: Page) {
  return page.evaluate(() => (window as unknown as { __briefingProbe: { calls: { command: string; args: Record<string, unknown> }[] } }).__briefingProbe.calls);
}

test('walks the groups by key, opens a change, its original, the Originals and a timeline mark, reading only local Git', async ({ page }) => {
  await open(page, 'digest');
  const digest = page.getByTestId('change-digest');
  await expect(digest.getByRole('heading').first()).toHaveText('33');
  const commands = new Set((await calls(page)).map(call => call.command));
  expect([...commands].filter(command => !GIT_READS.has(command))).toEqual([]);

  const listbox = page.getByTestId('change-digest-groups').getByRole('listbox');
  await expect(digest.locator('[aria-expanded]')).toHaveCount(0);
  await expect(listbox.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  const map = listbox.getByRole('option', { name: 'map: 18 changes', exact: true });
  await map.focus();
  await page.keyboard.press('ArrowDown');
  await expect(listbox.getByRole('option', { name: 'brand: 6 changes', exact: true })).toBeFocused();
  await expect(listbox.getByRole('option', { name: 'brand: 6 changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('change-digest-group').getByRole('heading')).toHaveText(/^brand\s*6$/);
  await page.keyboard.press('End');
  await expect(listbox.getByRole('option', { name: 'Other changes: 2 changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(map).toBeFocused();
  await expect(map).toHaveAttribute('aria-selected', 'true');

  const rows = page.locator('[data-digest-list="label:map"] [data-change-hash]');
  await expect(rows).toHaveCount(18);
  await expect(page.getByRole('link', { name: '결제 승인', exact: true }).first()).toHaveAttribute('href', /\/topology\/\?p=/);
  const row = rows.nth(2);
  const title = (await row.getAttribute('title'))!;
  await expect(row).not.toContainText('(map)');
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  const detail = page.getByTestId('change-detail');
  await expect(detail).toHaveCount(1);
  await expect(detail).toContainText(/files? changed/);
  await detail.getByRole('button', { name: `Read commit: ${title}`, exact: true }).click();
  await expect(page.locator('[data-commit-reader]').getByRole('heading', { name: title })).toBeVisible();
  await expect(digest).toBeHidden();
  await page.locator('[data-commit-reader]').getByRole('button', { name: 'Back to summary', exact: true }).click();
  await expect(row).toBeFocused();
  await expect(map).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('change-detail')).toHaveCount(1);
  await detail.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByTestId('change-detail')).toHaveCount(0);
  await expect(row).toBeFocused();
  await row.click();
  await expect(detail).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('change-detail')).toHaveCount(0);
  await expect(row).toBeFocused();

  const range = await page.getByTestId('briefing-range').textContent();
  const originals = page.getByTestId('change-originals');
  await originals.click();
  await expect(page.getByTestId('briefing-prs')).toBeVisible();
  await expect(page.getByTestId('briefing-commits')).toBeVisible();
  await expect(page.getByTestId('briefing-source-browser')).toBeVisible();
  await expect(page.getByTestId('briefing-range')).toHaveText(range!);
  await page.getByTestId('change-back-to-summary').click();
  await expect(originals).toBeFocused();
  await expect(digest).toBeVisible();

  const marks = page.getByTestId('change-digest-timeline').locator('[data-timeline-mark]');
  await expect(marks).toHaveCount(33);
  const mark = marks.nth(26);
  await expect(mark).toHaveAttribute('aria-label', '15:30: 1 change');
  await mark.focus();
  await expect(page.getByTestId('change-digest-timeline-readout')).toHaveText('15:30 · design(harness): tell guidance lines apart 2');
  await mark.click();
  await expect(listbox.getByRole('option', { name: 'harness: 3 changes', exact: true })).toHaveAttribute('aria-selected', 'true');
  const marked = page.locator(`[data-digest-list="label:harness"] [data-change-hash="${await mark.getAttribute('data-timeline-mark')}"]`);
  await expect(marked).toHaveAttribute('aria-pressed', 'true');
  await expect(marked).toBeFocused();
  await expect(page.getByTestId('change-detail')).toBeVisible();
});

test('opens a change beside the whole list where the scope pane is wide, and under a shortened list where it is not', async ({ page }) => {
  await open(page, 'digest');
  const rows = page.locator('[data-digest-list="label:map"] [data-change-hash]');
  await expect(rows).toHaveCount(18);
  await page.setViewportSize({ width: 1512, height: 982 });
  await rows.nth(2).click();
  const detail = page.getByTestId('change-detail');
  await expect(detail).toBeVisible();
  const wide = await page.evaluate(() => {
    const list = document.querySelector('[data-digest-list="label:map"] [data-change-list]')!.getBoundingClientRect();
    const shown = document.querySelector('[data-testid="change-detail"]')!.getBoundingClientRect();
    return { listRight: list.right, listHeight: list.height, detailLeft: shown.left };
  });
  expect(wide.detailLeft).toBeGreaterThanOrEqual(wide.listRight);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => page.evaluate(() => {
    const list = document.querySelector('[data-digest-list="label:map"] [data-change-list]')!.getBoundingClientRect();
    const shown = document.querySelector('[data-testid="change-detail"]')!.getBoundingClientRect();
    return shown.top >= list.bottom && list.height < 18 * 40;
  })).toBe(true);
});

test('gives the notable cards in one row one height when their titles wrap differently', async ({ page }) => {
  await open(page, 'digest');
  const cards = page.getByTestId('change-digest-notable').locator('[data-notable-card]');
  await expect(cards).toHaveCount(2);
  await page.setViewportSize({ width: 900, height: 900 });
  const boxes = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect()).map(box => ({ top: box.top, height: box.height })));
  const titles = await cards.locator('[data-change-hash]').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
  expect(titles[0]).toBeGreaterThan(titles[1]);
  expect(boxes[1].top).toBe(boxes[0].top);
  expect(boxes[1].height).toBe(boxes[0].height);
});

test('offers the latest changes from an empty period the person chose', async ({ page }) => {
  await open(page, 'digest-latest');
  await expect(page.getByTestId('change-digest')).toBeVisible();
  await page.getByRole('button', { name: 'Next period', exact: true }).click();
  await expect(page.getByTestId('change-digest-empty')).toContainText('Nothing was merged in this period.');
  await expect(page.getByTestId('change-digest-groups')).toHaveCount(0);
  await page.getByRole('button', { name: 'Go to the latest changes', exact: true }).click();
  await expect(page.getByTestId('change-digest').getByRole('heading').first()).toHaveText('33');
});
