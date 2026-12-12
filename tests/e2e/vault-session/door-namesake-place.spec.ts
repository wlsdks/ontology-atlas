import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, seedKnownDesktopFolders } from '../desktop-rail-arrival-harness';

/**
 * Namesakes' place lines cut their shared head and keep the part that tells them apart. The cut ends
 * in its ellipsis and the differing part follows it directly, at the same distance on every row: a
 * CSS ellipsis drops whole glyphs and left a gap of its own size (0 to 14 px) before that part.
 */

const HOME = '/Users/probe/projects/inspections/round-four/fixtures/home';
const PATHS = [`${HOME}/storefront/ontology`, `${HOME}/client-a/ontology`, `${HOME}/client-b/ontology`];

/** Each place line's cut, as drawn. */
const placeRows = (page: Page) =>
  page.getByTestId('recent-vault-place').evaluateAll((lines) =>
    lines.map((line) => {
      const head = line.querySelector<HTMLElement>('[data-testid="recent-vault-place-shared"]');
      const tail = line.querySelector<HTMLElement>('[data-testid="recent-vault-place-differing"]')!;
      if (!head) return { text: '', inkRight: Number.NaN, tailLeft: 0, lineRight: 0, roomLeft: 0, nextWidth: 0, clipped: true };
      const range = document.createRange();
      range.selectNodeContents(head);
      const rects = [...range.getClientRects()];
      // The next character the cut left out, measured in the line's unseen whole head.
      const text = head.textContent ?? '';
      const whole = [...line.querySelectorAll('[aria-hidden]')].at(-1)?.firstChild;
      const kept = text.length - 1;
      let nextWidth = Number.POSITIVE_INFINITY;
      if (whole instanceof Text && kept < whole.data.length - 1) {
        range.setStart(whole, kept);
        range.setEnd(whole, kept + 1);
        nextWidth = range.getBoundingClientRect().width;
      }
      return {
        text,
        inkRight: Math.max(...rects.map((rect) => rect.right)),
        tailLeft: tail.getBoundingClientRect().left,
        lineRight: line.getBoundingClientRect().right,
        roomLeft: line.getBoundingClientRect().right - tail.getBoundingClientRect().right,
        nextWidth,
        clipped: head.scrollWidth > head.clientWidth + 1 || tail.getBoundingClientRect().right > line.getBoundingClientRect().right + 1,
      };
    }),
  );

// The smallest window is where the cut is tightest; a wider one walks the same rows.
for (const [width, height] of [[1040, 720]] as const) {
  test(`a namesake's differing folder follows its cut place at one distance (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(PATHS.map((path) => [path, {}])) });
    await seedKnownDesktopFolders(page, PATHS.map((path, index) => ({ path, hoursAgo: index, counts: { documents: 3, concepts: 2 } })));
    await page.goto('/ko/?guides=off');
    await expect(page.getByTestId('recent-vault-place-differing')).toHaveCount(3, { timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    // A font that arrives after the first fit changes the glyphs' widths, not the line's: the
    // cut follows it. Wider letter spacing stands in for the late font.
    const early = await placeRows(page);
    await page.addStyleTag({ content: '[data-testid="recent-vault-place"] { letter-spacing: 0.08em; }' });
    await expect.poll(async () => (await placeRows(page)).map((row) => row.text), { message: 'the cut refits to the new glyphs' }).not.toEqual(early.map((row) => row.text));
    const rows = await placeRows(page);
    for (const row of rows) {
      expect(row.text, 'the shared head is cut and ends in its ellipsis').toMatch(/…$/);
      expect(row.clipped, 'nothing in the line is clipped by the box').toBe(false);
      expect(Math.abs(row.tailLeft - row.inkRight), `the differing part follows the ellipsis (${row.text})`).toBeLessThanOrEqual(1);
      // A cut that keeps too little leaves room the next character would have filled.
      expect(row.roomLeft, `the cut keeps every character that fits (${row.text})`).toBeLessThan(row.nextWidth + 1);
    }
  });
}
