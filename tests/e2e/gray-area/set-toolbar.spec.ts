import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { waitForAnimationsDone, waitForBoxStill, waitFrames } from '../settle';
import { chooseConceptSet, grayAreaPanel, installGrayAreaHarness, openChangedPage } from './harness';

/**
 * A chosen set adds two pieces to the map's toolbar: the set itself, and the press that finds what
 * the ontology misses in it. Nothing in the row lies over anything else at any width from 1024, also
 * while an agent works and its chip says so.
 */

const WIDTHS = [1024, 1040, 1180, 1280, 1512] as const;
const MEMBERS = { en: ['Retry dispatch', 'Write policy'], ko: ['재시도 전달', '쓰기 권한 규칙'] } as const;
const NAMES = { en: 'Everything a retry touches on its way out', ko: '재시도할 때 바깥으로 나가며 거치는 모든 곳' } as const;

type Words = { grayArea: Record<string, string>; constellations: { nameLabel: string; save: string } };
const wordsOf = (locale: string) => JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as Words;

/** Every visible press of the row, left to right, with what stands around the ones that matter here. */
function readRow(page: Page) {
  return page.evaluate(() => {
    const toolbar = document.querySelector<HTMLElement>('[data-testid="topology-top-toolbar"]')!;
    const pieces = [...toolbar.querySelectorAll<HTMLElement>('button, a')]
      .filter((piece) => !piece.closest('[inert]') && !piece.closest('[role="menu"], [data-topology-popover]'))
      .map((piece) => {
        const { left, right, top, bottom, width } = piece.getBoundingClientRect();
        return { id: piece.dataset.testid ?? piece.textContent ?? '', group: piece.closest<HTMLElement>('[data-chrome-group]')?.dataset.testid ?? null, left, right, top, bottom, width };
      })
      .filter((piece) => piece.width > 1);
    const label = (id: string) => {
      const name = document.querySelector<HTMLElement>(`[data-testid="${id}"] [data-chip-label]`);
      return name ? { shown: name.getClientRects().length > 0, cut: name.scrollWidth > name.clientWidth, width: name.clientWidth } : null;
    };
    return { pieces, set: label('saved-constellation-active'), entry: label('gray-area-set-entry'), fold: toolbar.dataset.toolbarFolded ?? '', right: toolbar.getBoundingClientRect().right };
  });
}

async function expectNothingOverlaps(page: Page, where: string) {
  await waitFrames(page, 4);
  await waitForBoxStill(page.getByTestId('topology-utility-action-lane'));
  await waitForBoxStill(page.getByTestId('saved-constellation-active'));
  const row = await readRow(page);
  for (const [at, piece] of row.pieces.entries()) {
    expect(piece.right, `${piece.id} ends inside the row, ${where}`).toBeLessThanOrEqual(row.right + 0.5);
    for (const other of row.pieces.slice(at + 1)) {
      // The agent's caret is drawn joined to the chip it belongs to.
      if (piece.group === 'map-activity-group' && other.group === piece.group) continue;
      const apart = piece.right <= other.left + 0.5 || other.right <= piece.left + 0.5 || piece.bottom <= other.top || other.bottom <= piece.top;
      expect(apart, `${piece.id} and ${other.id} lie apart, ${where}: ${JSON.stringify([piece, other])}`).toBe(true);
    }
  }
  // The set's name gives way only after the press beside it has: an icon says what it does, half a name less.
  if (row.set!.cut) {
    expect(row.entry!.shown, `the press folded first, ${where}`).toBe(false);
    expect(row.set!.width, `enough of the name is left to know the set, ${where}`).toBeGreaterThanOrEqual(40);
  }
  return row;
}

for (const locale of ['en', 'ko'] as const) {
  test(`a chosen set with a long name leaves the toolbar in one row without overlap, ${locale}`, async ({ page }) => {
    test.setTimeout(90_000);
    const words = wordsOf(locale);
    const name = NAMES[locale];
    await page.setViewportSize({ width: 1512, height: 900 });
    await installGrayAreaHarness(page, { locale, concept: null, runtimeIds: ['claude-acp'] });
    await page.goto(`/${locale}/topology/?guides=off&e2e=1`);
    await chooseConceptSet(page, { ...words.constellations, name }, MEMBERS[locale]);
    const atEveryWidth = async (state: string) => {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        if (process.env.LOOK_OUT) { await waitFrames(page, 6); await page.screenshot({ path: `${process.env.LOOK_OUT}/toolbar-${state}-${locale}-${width}.png`, clip: { x: 0, y: 0, width, height: 120 } }); }
        await expectNothingOverlaps(page, `${state} at ${width}`);
      }
    };
    await atEveryWidth('idle');

    await page.setViewportSize({ width: 1040, height: 900 });
    const entry = page.getByTestId('gray-area-set-entry');
    await expect(entry, 'the folded press keeps its name').toHaveAccessibleName(words.grayArea.entry!);
    await entry.focus();
    await expect(page.getByRole('tooltip')).toHaveText(words.grayArea.entry!);
    await page.getByTestId('saved-constellation-active').focus();
    await expect(page.getByRole('tooltip')).toContainText(name);

    await page.setViewportSize({ width: 1512, height: 900 });
    await entry.click();
    await page.getByRole('button', { name: words.grayArea.check, exact: true }).click();
    await openChangedPage(page);
    await waitForAnimationsDone(grayAreaPanel(page));
    await page.getByRole('button', { name: words.grayArea.askBtn!.replace('{agent}', 'Claude Agent') }).click();
    await page.getByRole('button', { name: words.grayArea.send, exact: true }).click();
    await page.getByRole('button', { name: words.grayArea.close, exact: true }).click();
    const elapsed = page.getByTestId('agent-activity-elapsed');
    await expect(elapsed).toBeVisible();
    const gap = await page.evaluate(() => {
      const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      return box('agent-activity-elapsed').left - box('agent-activity-status').right;
    });
    expect(gap, 'the seconds stand off the status like any value after a label').toBeGreaterThanOrEqual(6);
    await atEveryWidth('working');
  });
}
