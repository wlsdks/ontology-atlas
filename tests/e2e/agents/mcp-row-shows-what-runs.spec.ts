import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';

/** Allow stands on the row, so however long its name is, all of what runs is there to read. */

const LONG_WORD = 'averyverylongservername';
const NAMES = {
  letters: LONG_WORD.repeat(18).slice(0, 400),
  'blank spaces': `n${'\u00a0'.repeat(400)}n`,
};
const VARIABLE = 'LOG_LEVEL_'.repeat(20);
const ROW = {
  id: 'c1',
  transport: 'stdio',
  command: `/opt/tools/${LONG_WORD.repeat(8)}/run`,
  args: ['--first', `--path=/srv/${LONG_WORD.repeat(6)}`, `a${' '.repeat(120)}b`, '--last'],
  env: [
    { name: VARIABLE, value: `/srv/${LONG_WORD.repeat(10)}` },
    { name: `${VARIABLE}TWO`, value: `/srv/${LONG_WORD.repeat(60)}` },
  ],
  headers: [],
  enabled: true,
};

/** The characters of `testId` that neither lie inside `frame`, the row unless another is named, nor in a box of it that scrolls. */
function lostCharacters(page: Page, testId: string, frame = 'connectors-item') {
  return page.getByTestId(testId).evaluate((target, frameId) => {
    const row = target.closest(`[data-testid="${frameId}"]`)!;
    const inside = (inner: DOMRect, outer: DOMRect) =>
      inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
    const scrolls = (start: Element | null) => {
      for (let box = start; box; box = box === row ? null : box.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
      }
      return null;
    };
    const lost: string[] = [];
    let read = 0;
    const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const box = scrolls(node.parentElement);
      const frame = (box ?? row).getBoundingClientRect();
      const text = node.textContent!;
      for (let at = 0; at < text.length; at += 1) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const rect = range.getBoundingClientRect();
        // Blanks the page itself folds away are no part of the text.
        if (rect.width === 0 && /\s/.test(text[at]!) && !getComputedStyle(node.parentElement!).whiteSpace.includes('break-spaces')) continue;
        // What the box scrolls to is measured where scrolling puts it.
        const seen = box
          ? new DOMRect(rect.x, Math.min(Math.max(rect.y, frame.top), frame.bottom - rect.height), rect.width, rect.height)
          : rect;
        read += 1;
        if (rect.width === 0 || !inside(seen, frame) || frame.right > innerWidth) lost.push(text[at]!);
      }
    }
    return { read, lost: lost.length, sample: lost.join('').slice(0, 300) };
  }, frame);
}

for (const [kind, name] of Object.entries(NAMES)) {
  test(`a name of 400 ${kind} leaves all of what runs on the row`, async ({ page }) => {
    await installDesktopRailRuntime(page, {
      'project.md': '---\nslug: project\nkind: project\ntitle: One\n---\nOne.\n',
      '.ontology-atlas/connectors.json': JSON.stringify({ version: 1, connectors: [{ ...ROW, name }] }),
    }, undefined, { replaceFixture: true });
    // Another tool on this computer has a server with as long a name.
    await page.addInitScript((found) => {
      const native = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, ...rest: unknown[]) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const { invoke } = native;
      native.invoke = (command, ...rest) => (command === 'discover_mcp_connectors' ? Promise.resolve({ connectors: [found], sources: [] }) : invoke(command, ...rest));
    }, { source: 'claude-code', name: `${name}2`, transport: 'stdio', command: ROW.command, args: ROW.args, url: null, envKeys: [], headerKeys: [], secretKeys: [] });
    await mountDesktopVault(page);
    await page.goto('/en/agents?mcp=connectors');
    const isWhole = async (testId: string, frame: string, least: number) => {
      const found = await lostCharacters(page, testId, frame);
      expect(found.read, testId).toBeGreaterThan(least);
      expect(found, `${testId} at ${page.viewportSize()!.width}`).toMatchObject({ lost: 0, sample: '' });
    };
    for (const width of [560, 760, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByTestId('connectors-item-allow')).toBeEnabled({ timeout: 60_000 });
      await isWhole('connectors-item-runs', 'connectors-item', 400);
      await expect(page.getByTestId('connectors-item-menu')).toBeInViewport({ ratio: 1 });
      const [named, press] = await Promise.all([page.getByTestId('connectors-item').locator('p[title]'), page.getByTestId('connectors-item-toggle')].map((one) => one.boundingBox()));
      expect(named!.x + named!.width, 'the name ends before the switch').toBeLessThanOrEqual(press!.x);
      await isWhole('connectors-item-waiting-passes', 'connectors-item', 1500);
    }
    await page.setViewportSize({ width: 560, height: 900 });
    // A dialog as tall as what it says would stand partly outside the window.
    const fits = (testId: string) => expect.poll(() => page.getByTestId(testId).evaluate((dialog) => {
      const { top, bottom } = dialog.getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    }), testId).toBe(true);
    await page.getByTestId('connectors-item-menu').click();
    await fits('connectors-item-dialog');
    await isWhole('connectors-item-dialog', 'connectors-item-dialog', 2000);
    await page.getByTestId('connectors-item-remove').click();
    await fits('connectors-item-remove-confirm');
    await isWhole('connectors-item-remove-confirm', 'connectors-item-remove-confirm', 400);
    await page.getByTestId('connectors-remove-cancel').click();
    await page.getByTestId('connectors-add-open').click();
    await isWhole('connectors-found-runs', 'connectors-found-item', 400);
  });
}
