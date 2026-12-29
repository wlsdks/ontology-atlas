import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { auditPage } from '../../../scripts/lib/design/ui-audit-probe.mjs';
import { parseRampNames, shouldFail } from '../../../scripts/lib/design/ui-audit-checks.mjs';
import { AXE_PATH } from '../axe-source-path';
import { waitForAnimationsDone, waitForBoxStill } from '../settle';
import { mountDesktopVault } from '../desktop-rail-arrival-harness';
import { gotoOriginals, installBriefingRuntime, openChangesFromRail, setBriefingMode, startInBriefingMode } from './change-briefing-fixture';
import { calls, enter, openCoverage, prepare, readPrs } from './git-pr-briefing-helpers';

/*
 * Reading on the Changes page where only a laid-out page can answer: where the page scroll rests
 * after a return, what the design audit and axe find, geometry under motion and wrapping, and equal
 * heights. Every press, read and focus return is proven in jsdom (`src/views/change-briefing/ui/page/`).
 */

// The installed app's content security policy refuses the inline axe script one walk injects.
test.use({ viewport: { width: 1920, height: 1080 }, bypassCSP: true });

const rampNames = () => parseRampNames(readdirSync('app/styles').filter(name => name.endsWith('.css')).map(name => readFileSync(`app/styles/${name}`, 'utf8')).join('\n'));

async function leaveAndReturn(page: Page) {
  await page.getByTestId('app-nav-rail').getByRole('link', { name: 'Map', exact: true }).click();
  await expect(page).toHaveURL(/topology/);
  // The address changes at once while Changes stays drawn until the map has loaded; a return needs it gone.
  await expect(page.getByTestId('briefing-narrative')).toHaveCount(0);
  await openChangesFromRail(page);
  await expect(page.getByTestId('briefing-narrative')).toBeVisible();
}

test('returns to the same long original and reading position after leaving Changes', async ({ page }, testInfo) => {
  await enter(page);
  await setBriefingMode(page, 'long-original');
  await readPrs(page);
  await page.getByTestId('briefing-originals').click();
  const row = page.getByRole('button', { name: /Keep map navigation readable PR #2925/ });
  const listPosition = await row.evaluate(element => element.closest('main')!.scrollTop);
  await row.click();
  const original = page.getByTestId('briefing-original');
  await expect(original).toContainText('Original section 159');
  const position = await original.evaluate(element => {
    const main = element.closest('main')!;
    main.scrollTop = 1800;
    return main.scrollTop;
  });
  expect(position).toBeGreaterThan(1000);
  await expect.poll(() => original.evaluate(element => element.closest('main')!.scrollTop)).toBe(position);
  await leaveAndReturn(page);
  await expect(original).toBeFocused();
  await expect.poll(() => original.evaluate(element => element.closest('main')!.scrollTop)).toBe(position);
  // While the route crossfades, a press on the title bar lands on the shell behind it.
  await expect(page.locator('html.route-crossfade')).toHaveCount(0);
  const audit = await auditPage(page, { width: 1920, rampNames: rampNames(), scope: 'main' });
  await testInfo.attach('restored-reading-audit', { body: JSON.stringify(audit, null, 2), contentType: 'application/json' });
  expect(shouldFail([audit]), JSON.stringify(audit.findings)).toBe(false);
  await original.getByRole('button', { name: 'Back to commits and PRs', exact: true }).first().click();
  await expect(row).toBeFocused();
  await expect.poll(() => row.evaluate(element => element.closest('main')!.scrollTop)).toBe(listPosition);
});

test('returns an expanded source list to the same row at the same place across routes', async ({ page }) => {
  await enter(page);
  await setBriefingMode(page, 'source-pages');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.getByTestId('briefing-originals').click();
  const sources = page.getByTestId('briefing-sources');
  await sources.getByRole('button', { name: /^Show \d+ more$/ }).click();
  const row = sources.locator('[data-control="row"]').nth(44);
  const before = await row.evaluate(element => {
    const main = element.closest('main')!;
    main.scrollTop += element.getBoundingClientRect().top - 300;
    return { scroll: main.scrollTop, top: element.getBoundingClientRect().top };
  });
  await row.click();
  await leaveAndReturn(page);
  await page.getByTestId('briefing-original').getByRole('button', { name: 'Back to commits and PRs', exact: true }).first().click();
  await expect(row).toBeFocused();
  await expect.poll(() => row.evaluate(element => ({ scroll: element.closest('main')!.scrollTop, top: element.getBoundingClientRect().top }))).toEqual(before);
});

test('formats a PR original that passes the design audit and opens a late cited passage in view', async ({ page }, testInfo) => {
  await enter(page);
  await page.evaluate(() => {
    const target = window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> } };
    const invoke = target.__TAURI_INTERNALS__.invoke;
    const body = ['## Changes', 'Changes: keep return controls visible.', '- Keep the chosen map.\n- Return to the same claim.', '```ts\nconst first = 1;\n```', '| Source | Status |\n| --- | --- |\n| Original | Kept |', ...Array.from({ length: 60 }, (_, index) => `Earlier author note ${index}.`), 'Why: panels hid navigation.'].join('\n\n');
    target.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await invoke(command, args);
      if (command === 'git_briefing_pull_descriptions') Object.assign((result as { descriptions: { body: string }[] }).descriptions[0], { body });
      return result;
    };
  });
  await readPrs(page);
  await page.getByTestId('briefing-originals').click();
  await page.getByRole('button', { name: /Keep map navigation readable/ }).click();
  const original = page.getByTestId('briefing-original');
  await expect(original.getByRole('heading', { name: 'Changes', exact: true })).toBeVisible();
  // Opening an original scrolls to it; the controls above then rest under the title bar, which the audit reads as covered.
  await original.evaluate(element => element.closest('main')!.scrollTo(0, 0));
  const audit = await auditPage(page, { width: 1920, rampNames: rampNames(), scope: 'main' });
  await testInfo.attach('formatted-original-audit', { body: JSON.stringify(audit, null, 2), contentType: 'application/json' });
  expect(shouldFail([audit]), JSON.stringify(audit.findings)).toBe(false);
  await original.getByRole('button', { name: 'Back to commits and PRs', exact: true }).first().click();
  await page.getByTestId('briefing-summary-mode').click();
  await page.getByRole('button', { name: 'Create summary', exact: true }).click();
  await page.getByRole('button', { name: 'Create period summary', exact: true }).click();
  await page.getByTestId('briefing-theme').getByRole('button', { name: 'Read source Keep map navigation readable', exact: true }).nth(1).click();
  await expect(original.locator('[data-source-selected="true"]')).toBeInViewport();
  // The period's presses stand at the top of the page, so a place they can be pressed from is a little way down it.
  const position = await original.evaluate(element => { const main = element.closest('main')!; main.scrollTop = 40; return main.scrollTop; });
  expect(position).toBe(40);
  await page.getByRole('button', { name: 'Next period', exact: true }).click();
  await page.getByRole('button', { name: 'Previous period', exact: true }).click();
  await expect.poll(() => original.evaluate(element => element.closest('main')!.scrollTop)).toBe(position);
});

test('keeps the period preview accessible, its long titles wrapped and its actions inside the smallest window', async ({ page }) => {
  await enter(page);
  await readPrs(page);
  const trigger = page.getByRole('button', { name: 'Create summary', exact: true });
  for (const width of [1512, 1040]) {
    await page.setViewportSize({ width, height: 900 });
    await trigger.click();
    await expect(page.getByRole('dialog', { name: 'Summarize this period', exact: true })).toBeVisible();
    await waitForAnimationsDone(page.getByRole('dialog'));
    await waitForBoxStill(page.getByRole('dialog'));
    await page.addScriptTag({ path: AXE_PATH });
    const result = await page.evaluate(async () => {
      const axe = (window as unknown as { axe: { run(context: Document, options: unknown): Promise<{ passes: unknown[]; violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe;
      return axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    });
    expect(result.passes.length, 'the open preview must apply a nonempty set of WCAG rules').toBeGreaterThanOrEqual(15);
    expect(result.violations.map(value => ({ id: value.id, nodes: value.nodes.map(node => ({ target: node.target, reason: node.failureSummary })) }))).toEqual([]);
    await page.getByRole('dialog').press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
  }
  await setBriefingMode(page, 'long-title');
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { capacity: number } }).__briefingProbe.capacity = 1000; });
  await prepare(page);
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /(?:commit or PR|commits or PRs) cannot be sent/ }).click();
  const title = dialog.getByRole('button', { name: /LongUnbrokenPullRequestTitle/ });
  const geometry = await title.evaluate(element => ({ width: element.getBoundingClientRect().width, scrollWidth: element.scrollWidth, parentWidth: element.parentElement!.getBoundingClientRect().width }));
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
  expect(geometry.width).toBeLessThanOrEqual(geometry.parentWidth + 1);
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await setBriefingMode(page, 'batch');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await setBriefingMode(page, 'long-original');
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { capacity: number } }).__briefingProbe.capacity = 20000; });
  await prepare(page);
  await page.setViewportSize({ width: 1040, height: 720 });
  await dialog.getByRole('button', { name: 'Preview what will be sent', exact: true }).click();
  const part = dialog.getByRole('combobox', { name: 'Choose a request to preview', exact: true });
  await part.click();
  await expect(page.getByRole('listbox')).toBeInViewport({ ratio: 1 });
  await page.getByRole('option').first().click();
  await dialog.getByRole('button', { name: 'Keep map navigation readable', exact: true }).click();
  const original = dialog.locator('pre');
  await expect(original).toContainText('Original section 159');
  for (const end of [false, true]) {
    if (end) await original.evaluate(element => element.scrollIntoView({ block: 'end' }));
    await waitForBoxStill(dialog);
    await expect(dialog.getByRole('button', { name: 'Create period summary', exact: true })).toBeInViewport();
  }
  expect(await calls(page, 'source_briefing_chat')).toHaveLength(0);
});

test('anchors modal choices during entry motion and dismisses them before the dialog', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await enter(page); await prepare(page);
  await page.getByRole('button', { name: 'Create period summary', exact: true }).click();
  await expect(page.getByTestId('briefing-theme')).toHaveCount(1);
  const samples = page.evaluate(() => new Promise<{ moving: number; maxDx: number; finalGap: number }>(resolve => {
    let moving = 0; let maxDx = 0; let steady = 0;
    function frame() {
      const dialog = document.querySelector('[data-testid="briefing-coverage-dialog"]');
      const trigger = dialog?.querySelector('[role="combobox"]');
      const list = dialog?.querySelector('[role="listbox"]');
      if (dialog && trigger && list) {
        const t = trigger.getBoundingClientRect(); const l = list.getBoundingClientRect();
        maxDx = Math.max(maxDx, Math.abs(t.left - l.left));
        if (getComputedStyle(dialog).transform !== 'none') { moving++; steady = 0; } else steady++;
        if (steady >= 4) {
          resolve({ moving, maxDx, finalGap: list.getAttribute('data-placement') === 'above' ? t.top - l.bottom : l.top - t.bottom });
          return;
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  await openCoverage(page);
  const trigger = page.getByRole('combobox', { name: 'Read part summaries', exact: true });
  await trigger.focus(); await trigger.press('ArrowDown');
  const measured = await samples;
  expect(measured.moving).toBeGreaterThan(0);
  expect(measured.maxDx).toBeLessThan(3);
  expect(Math.abs(measured.finalGap - 4)).toBeLessThan(1);
  await trigger.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.getByTestId('briefing-coverage-dialog')).toBeVisible();
  await expect(trigger).toBeFocused();
  await page.evaluate(() => document.addEventListener('mousedown', event => {
    if ((event.target as Element).closest('[role="combobox"]')) event.preventDefault();
  }));
  await page.getByRole('button', { name: 'Close coverage', exact: true }).focus();
  await trigger.click();
  await expect(trigger).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.getByTestId('briefing-coverage-dialog')).toBeVisible();
  await trigger.press('Escape');
  await expect(page.getByTestId('briefing-coverage-dialog')).toHaveCount(0);
});

test('lines up the PR toolbar and keeps a long PR list inside the smallest window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await gotoOriginals(page, '/en/changes/?guides=off');
  await setBriefingMode(page, 'inventory-large');
  await page.getByRole('button', { name: 'Read GitHub PRs' }).click();
  const periodHeight = await page.getByRole('combobox', { name: 'Period' }).evaluate(element => element.getBoundingClientRect().height);
  const rangeHeight = await page.getByRole('button', { name: 'Choose dates' }).evaluate(element => element.parentElement!.getBoundingClientRect().height);
  expect(Math.abs(periodHeight - rangeHeight)).toBeLessThanOrEqual(2);
  // The app's smallest window: the list is at its narrowest there.
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.getByRole('textbox', { name: 'Find loaded PRs by title or number' }).fill('#60');
  await expect(page.getByRole('button', { name: /Change request 60/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('gives the notable digest cards in one row one height when their titles wrap differently', async ({ page }) => {
  await startInBriefingMode(page, 'digest');
  await installBriefingRuntime(page);
  await mountDesktopVault(page);
  await page.goto('/en/changes/?guides=off');
  const cards = page.getByTestId('change-digest-notable').locator('[data-notable-card]');
  await expect(cards).toHaveCount(2);
  await page.setViewportSize({ width: 900, height: 900 });
  const boxes = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect()).map(box => ({ top: box.top, height: box.height })));
  const titles = await cards.locator('[data-change-hash]').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
  expect(titles[0]).toBeGreaterThan(titles[1]);
  expect(boxes[1].top).toBe(boxes[0].top);
  expect(boxes[1].height).toBe(boxes[0].height);
});

test('holds the original reader in place when a waiting explanation finishes', async ({ page }) => {
  await enter(page); await prepare(page);
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { hold: boolean } }).__briefingProbe.hold = true; });
  await page.getByRole('button', { name: 'Create period summary', exact: true }).click();
  await expect.poll(() => calls(page, 'source_briefing_chat').then(values => values.length)).toBe(1);
  await page.getByTestId('briefing-originals').click();
  await page.getByRole('button', { name: /Keep map navigation readable PR #2925/ }).click();
  const original = page.getByTestId('briefing-original');
  await expect(original).toBeFocused();
  await waitForBoxStill(original);
  const readerTop = await original.evaluate(element => element.getBoundingClientRect().top);
  await page.evaluate(() => { (window as unknown as { __briefingProbe: { release: () => void } }).__briefingProbe.release(); });
  await expect(page.getByTestId('briefing-theme')).toHaveCount(1);
  await waitForBoxStill(original);
  await expect(original).toBeInViewport();
  expect(Math.abs(await original.evaluate(element => element.getBoundingClientRect().top) - readerTop)).toBeLessThanOrEqual(1);
});

test('offers a visible return at the end of a long original and brings its citation back into view', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = runtime.invoke;
    runtime.invoke = async (command, args) => {
      const result = await invoke(command, args);
      if (command === 'git_briefing_pull_descriptions') {
        const response = result as { descriptions: { body: string }[] };
        response.descriptions[0].body += '\n\n## Original details\n\n' + Array.from({ length: 80 }, (_, index) => `Original inspection note ${index}: retain the full source context.`).join('\n');
      }
      return result;
    };
  });
  await prepare(page);
  await page.getByRole('button', { name: 'Create period summary', exact: true }).click();
  await page.setViewportSize({ width: 1512, height: 900 });
  const citation = page.getByTestId('briefing-theme').getByRole('button', { name: 'Read source Keep map navigation readable', exact: true }).first();
  await citation.click();
  const original = page.getByTestId('briefing-original');
  await expect(original).toContainText('Original inspection note 79:');
  await original.locator('[data-source-passage]').last().evaluate(element => element.scrollIntoView({ block: 'end' }));
  await page.mouse.wheel(0, 160);
  const back = original.getByRole('button', { name: 'Back to summary', exact: true }).last();
  await expect(back).toBeInViewport();
  await back.click();
  await expect(citation).toBeFocused();
  await expect(citation).toBeInViewport();
});
