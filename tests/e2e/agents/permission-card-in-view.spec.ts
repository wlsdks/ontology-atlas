import { expect, test, type Locator, type Page } from '@playwright/test';

import { openLibraryWorkScenario } from '../library-work-harness';

/** However much a card has to say, its answers, the message box and Stop stay whole inside the panel. */

type Ask = NonNullable<Parameters<typeof openLibraryWorkScenario>[1]>;

const LONG = 'averyverylongcapabilityname'.repeat(3);
const ASKS: Record<string, Ask> = {
  review: { permissionKind: 'ontology-patch', permissionInput: { slug: `capabilities/${LONG}`, body: `${'A changed line of the body.\n'.repeat(30)}` } },
  file: { filePermission: true, permissionFile: `wiki/${`${LONG}/`.repeat(6)}page.md` },
  command: { permissionCommand: `rm -rf ${`/Users/someone/${LONG}/`.repeat(12)}` },
};
const WINDOWS = [{ width: 1512, height: 900 }, { width: 1040, height: 720 }];

/** Far more work above the request than any window shows. */
const LONG_WORK = [Array.from({ length: 80 }, (_, index) => `Paragraph ${index} of what the agent did before it asked.`).join('\n\n')];

async function openCard(page: Page, ask: Ask, size: { width: number; height: number }, workBefore: readonly string[] = []) {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem('atlas.acp-chat.width', '344'));
  const harness = await openLibraryWorkScenario(page, ask);
  if (workBefore.length > 0) {
    await harness.stream(page, workBefore, { perSecond: 60 });
    await expect(page.getByTestId('talk-transcript')).toContainText('Paragraph 79');
  }
  await harness.read(page);
  await harness.wait(page);
  const card = page.getByTestId('talk-permission-card');
  // A conversation put away for the list of pages opens by itself for what the person has to answer.
  await expect(card).toBeVisible();
  await card.evaluate((el) => Promise.all(el.closest('[data-surface-state]')!.getAnimations({ subtree: true }).map((motion) => motion.finished)));
  return card;
}

/** The controls a person cannot see whole, or whose centre something else covers. */
const outOfReach = (page: Page) => page.getByTestId('agent-talk-panel').evaluate((panel) => {
  const frame = panel.getBoundingClientRect();
  return ['talk-permission-reject', 'talk-permission-allow', 'talk-composer', 'talk-stop'].filter((id) => {
    const part = panel.querySelector(`[data-testid="${id}"]`);
    if (!part) return true;
    const box = part.getBoundingClientRect();
    const seen = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return box.top < frame.top - 0.5 || box.bottom > Math.min(frame.bottom, innerHeight) + 0.5 || !(seen && part.contains(seen));
  });
});

for (const size of WINDOWS) for (const [name, ask] of Object.entries(ASKS)) {
  test(`the ${name} card leaves its answers and Stop in reach at ${size.width}×${size.height}`, async ({ page }) => {
    const card = await openCard(page, ask, size);
    expect(await outOfReach(page), 'cut off or covered').toEqual([]);
    const question = card.getByTestId('talk-permission-question');
    const body = card.getByTestId('talk-permission-body-scroll');
    const seen = () => body.evaluate((el) => {
      const [box, frame] = [el, el.parentElement!].map((part) => part.getBoundingClientRect());
      return Math.min(box!.bottom, frame!.bottom) - Math.max(box!.top, frame!.top);
    });
    if (await seen() < 48) await expect(question, 'nothing says the question goes on below').toHaveCSS('mask-image', /gradient/);
    for (const part of [question, body]) {
      await part.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      expect(await part.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1), 'the end cannot be scrolled to').toBe(true);
    }
    expect(await seen(), 'the question cannot be brought into view').toBeGreaterThanOrEqual(48);
    expect(await outOfReach(page), 'reading the question moved an answer away').toEqual([]);
  });
}

for (const size of WINDOWS) test(`a command longer than the card says it goes on, until its end is read, at ${size.width}×${size.height}`, async ({ page }) => {
  const steps = Array.from({ length: 60 }, (_, index) => `echo step ${index}`).join('\n');
  const card = await openCard(page, { permissionCommand: `${steps}\nrm -rf /tmp/last` }, size);
  const words = card.getByTestId('talk-permission-command-goes-on');
  await expect(words).toBeVisible();
  const allow = () => card.getByTestId('talk-permission-allow').boundingBox();
  const before = await allow();
  for (const part of ['talk-permission-question', 'talk-permission-body-scroll']) await card.getByTestId(part).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(words).toBeHidden();
  expect(await allow(), 'reading to the end moved Allow').toEqual(before);
  expect(await outOfReach(page)).toEqual([]);
});

for (const size of WINDOWS) test(`a long conversation takes no room from the change that is asked at ${size.width}×${size.height}`, async ({ page, browser }) => {
  const ask: Ask = { filePermission: true, permissionFile: 'wiki/risk.md', permissionText: Array.from({ length: 12 }, (_, index) => `Line ${index} of the page.`).join('\n') };
  const shown = (card: Locator) => card.getByTestId('talk-permission-body-scroll').evaluate((el) => {
    const [box, frame] = [el, el.parentElement!].map((part) => part.getBoundingClientRect());
    return Math.round(Math.min(box!.bottom, frame!.bottom) - Math.max(box!.top, frame!.top));
  });
  const afterShortWork = await shown(await openCard(page, ask, size));
  const later = await (await browser.newContext()).newPage();
  const afterLongWork = await shown(await openCard(later, ask, size, LONG_WORK));
  expect(afterShortWork, 'the change is readable to begin with').toBeGreaterThanOrEqual(96);
  expect(afterLongWork).toBe(afterShortWork);
  expect(await outOfReach(later), 'cut off or covered').toEqual([]);
  await later.context().close();
});
