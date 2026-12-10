import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, seedKnownDesktopFolders } from '../desktop-rail-arrival-harness';

/**
 * Namesakes' place lines cut their shared head and keep the part that tells them apart. The cut ends
 * in its ellipsis and the differing part follows it directly, at the same distance on every row: a
 * CSS ellipsis drops whole glyphs and left a gap of its own size (0 to 14 px) before that part.
 */

const HOME = '/Users/probe/projects/inspections/round-four/fixtures/home';
const PATHS = [`${HOME}/storefront/ontology`, `${HOME}/client-a/ontology`, `${HOME}/client-b/ontology`];

for (const [width, height] of [[1040, 720], [1512, 900]] as const) {
  test(`a namesake's differing folder follows its cut place at one distance (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(PATHS.map((path) => [path, {}])) });
    await seedKnownDesktopFolders(page, PATHS.map((path, index) => ({ path, hoursAgo: index, counts: { documents: 3, concepts: 2 } })));
    await page.goto('/ko/?guides=off');
    await expect(page.getByTestId('recent-vault-place-differing')).toHaveCount(3, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    const rows = await page.getByTestId('recent-vault-place').evaluateAll((lines) =>
      lines.map((line) => {
        const head = line.querySelector<HTMLElement>('[data-testid="recent-vault-place-shared"]');
        const tail = line.querySelector<HTMLElement>('[data-testid="recent-vault-place-differing"]')!;
        if (!head) return { text: '', inkRight: Number.NaN, tailLeft: 0, lineRight: 0, clipped: true };
        const range = document.createRange();
        range.selectNodeContents(head);
        const rects = [...range.getClientRects()];
        return {
          text: head.textContent ?? '',
          inkRight: Math.max(...rects.map((rect) => rect.right)),
          tailLeft: tail.getBoundingClientRect().left,
          lineRight: line.getBoundingClientRect().right,
          clipped: head.scrollWidth > head.clientWidth + 1 || tail.getBoundingClientRect().right > line.getBoundingClientRect().right + 1,
        };
      }),
    );
    for (const row of rows) {
      expect(row.text, 'the shared head is cut and ends in its ellipsis').toMatch(/…$/);
      expect(row.clipped, 'nothing in the line is clipped by the box').toBe(false);
      expect(Math.abs(row.tailLeft - row.inkRight), `the differing part follows the ellipsis (${row.text})`).toBeLessThanOrEqual(1);
    }
  });
}
