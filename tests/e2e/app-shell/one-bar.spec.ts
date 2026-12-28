import { expect, test, type Page } from '@playwright/test';

import { agentTurnFolder, openAgentTurnMap } from '../agents/agent-turn-on-map';
import { waitForAnimationsDone, waitForPageSettled, waitFrames } from '../settle';

/**
 * The title bar is one bar: from one entry of the rail to the next its height, the page's name and
 * Moru keep their place, with views in it or without, and with the conversation shut or open.
 */

/** Where every page's name starts in the window, clear of the macOS window buttons, at either width of the rail. */
const NAME_X = 84;
const BAR = 44;

interface Bar { bar: number[]; name: { left: number; top: number; height: number }; views: string | null; h1s: number; underHim: string[]; past: string[] }

const readBar = (page: Page): Promise<Bar> => page.evaluate(() => {
  const shown = (element: Element) => element.getClientRects().length > 0;
  const bar = [...document.querySelectorAll('[data-page-header-bar]')].find(shown)!;
  const name = bar.querySelector('[data-page-title]')!.getBoundingClientRect();
  const box = bar.getBoundingClientRect();
  const him = document.querySelector('[data-testid="moru-figure"]')?.getBoundingClientRect();
  const controls = [...document.querySelectorAll('[data-app-shell-pane] :is(button, a, input, [role=tab], [role=combobox])')].filter(shown).filter((control) => control.getBoundingClientRect().width > 2);
  const label = (control: Element) => `${control.tagName} ${control.getAttribute('data-testid') ?? ''} ${control.textContent?.trim().slice(0, 30)}`;
  return {
    bar: [box.top, box.height],
    name: { left: Math.round(name.left * 10) / 10, top: Math.round(name.top * 10) / 10, height: name.height },
    views: bar.querySelector('[data-page-tabs]')?.getAttribute('data-page-tabs') ?? null,
    h1s: [...document.querySelectorAll('h1')].filter(shown).length,
    underHim: him ? controls.filter((control) => {
      const its = control.getBoundingClientRect();
      return its.left < him.right && him.left < its.right && its.top < him.bottom && him.top < its.bottom;
    }).map(label) : [],
    past: controls.filter((control) => bar.contains(control) && !control.closest('[data-scroll-x]') && control.getBoundingClientRect().right > box.right).map(label),
  };
});

/** Where he stands, `null` on a page that has no place for him (Work). */
const him = (page: Page) => page.evaluate(() => {
  const figure = [...document.querySelectorAll('[data-testid="moru-figure"], [data-testid="moru-seated-figure"]')].find((each) => each.getClientRects().length > 0);
  if (!figure) return null;
  const { left, width, bottom } = figure.getBoundingClientRect();
  return `${figure.getAttribute('data-testid')} ${Math.round(left + width / 2)},${Math.round(bottom)}`;
});

async function walk(page: Page) {
  const tiles = await page.locator('[data-testid^="app-nav-rail-item-"]').evaluateAll((items) => items.map((item) => item.getAttribute('data-testid')!).filter((id) => !id.endsWith('-map')));
  expect(tiles.length, 'the rail has its destinations').toBeGreaterThan(5);
  const seen: (Bar & { tile: string; him: string | null })[] = [];
  for (const tile of tiles) {
    await page.getByTestId(tile).click();
    await expect(page.getByTestId(tile)).toHaveAttribute('data-active', 'true');
    await waitForPageSettled(page);
    await waitForAnimationsDone(page.locator('body'));
    seen.push({ tile, ...(await readBar(page)), him: await him(page) });
  }
  return seen;
}

for (const { width, height } of [{ width: 1728, height: 1085 }, { width: 1040, height: 720 }]) {
  for (const names of ['icons', 'names']) {
    test(`at ${width}x${height} with ${names} on the rail, the name, the bar and Moru keep one place on every destination`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.addInitScript((kept) => localStorage.setItem('atlas.appearance.rail-names', kept), names);
      await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'ko', width, height, reducedMotion: true });
      const chat = page.getByTestId('agent-talk-panel');
      for (const isChatOpen of [true, false]) {
        await test.step(isChatOpen ? 'with the conversation open' : 'with it shut', async () => {
          await page.getByTestId('app-nav-rail-item-git').click();
          await expect(page.locator('[data-page-header-bar]').first()).toBeVisible();
          if ((await chat.isVisible()) !== isChatOpen) await page.keyboard.press('ControlOrMeta+j');
          await expect(chat).toBeVisible({ visible: isChatOpen });
          const seen = await walk(page);
          for (const { tile, bar, name, h1s, underHim, past } of seen) {
            expect(bar, `${tile}: the bar`).toEqual([0, BAR]);
            expect(name, `${tile}: the name`).toEqual({ ...seen[0]!.name, left: NAME_X });
            expect(h1s, `${tile}: one h1`).toBe(1);
            expect(underHim, `${tile}: a control under Moru`).toEqual([]);
            expect(past, `${tile}: a control past the bar`).toEqual([]);
          }
          const places = seen.flatMap(({ him: place }) => (place?.startsWith(isChatOpen ? 'moru-seated' : 'moru-figure') ? [place] : []));
          expect(places.length, 'he was seen').toBeGreaterThan(3);
          expect([...new Set(places)], 'where he stood').toHaveLength(1);
          const views = seen.map((each) => each.views);
          expect(views, 'pages without views are among them').toContain(null);
          if (!isChatOpen) expect(views, 'views stand in the bar').toContain('bar');
          if (width === 1728 && !isChatOpen) expect(views, 'no page of a wide window spends a second row').not.toContain('below');
        });
      }
    });
  }
}

test('a narrower window takes the words of the presses, then the folder’s name, then the views from the bar, and gives them back', async ({ page }) => {
  await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 900, reducedMotion: true });
  await page.getByTestId('analysis-workbench-close').click();
  await page.getByTestId('app-nav-rail-item-agents').click();
  const views = page.locator('[data-page-tabs]');
  const folder = page.locator('[data-page-header-bar] [data-folder-seat] [data-chip-label]');
  const tab = page.getByTestId('agents-tab-mcp');
  await expect(views).toHaveAttribute('data-page-tabs', 'bar');
  await tab.focus();
  const room = async (width: number) => {
    await page.addStyleTag({ content: `:root { --app-page-right-room: ${1728 - 52 - width}px !important; }` });
    await expect.poll(() => page.getByTestId('app-shell-body-slot').evaluate((pane) => pane.clientWidth)).toBe(Math.min(width, 1668));
    // The bar answers its new width within the frame after.
    await waitFrames(page, 2);
    return page.evaluate(() => {
      const row = document.querySelector('[data-page-header-row]')!;
      return [row.hasAttribute('data-actions-icons'), row.hasAttribute('data-folder-name-away'), row.querySelector('[data-page-tabs]')!.getAttribute('data-page-tabs') === 'below'].map(Number);
    });
  };
  const seen: number[][] = [];
  for (let width = 900; width >= 500; width -= 8) seen.push(await room(width));
  const sums = seen.map((each) => each.join(''));
  expect([...new Set(sums)].slice(0, 4), 'the order things leave in').toEqual(['000', '100', '110', expect.stringMatching(/1$/)]);
  await expect(views).toHaveAttribute('data-page-tabs', 'below');
  await expect(tab, 'the views keep the keyboard as they move').toBeFocused();
  await expect(page.locator('[data-page-title]')).toBeInViewport({ ratio: 1 });
  expect(await room(1200)).toEqual([0, 0, 0]);
  await expect(folder).toBeVisible();
  await expect(tab).toBeFocused();
});
