import { expect, test, type Page } from '@playwright/test';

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

async function openCard(page: Page, ask: Ask, size: { width: number; height: number }, beforeAsking?: () => Promise<void>) {
  await page.setViewportSize(size);
  await page.addInitScript(() => localStorage.setItem('atlas.acp-chat.width', '344'));
  const harness = await openLibraryWorkScenario(page, ask);
  await beforeAsking?.();
  await harness.read(page);
  await harness.wait(page);
  const card = page.getByTestId('acp-permission-card');
  await expect(card).toBeAttached();
  // Beside no conversation, the list of pages being written leads to the question.
  if (!await card.isVisible()) await page.getByTestId('library-writing-request').click();
  await expect(card).toBeVisible();
  await card.evaluate((el) => Promise.all(el.closest('[data-surface-state]')!.getAnimations({ subtree: true }).map((motion) => motion.finished)));
  return card;
}

/** The controls a person cannot see whole, or whose centre something else covers. */
const outOfReach = (page: Page) => page.getByTestId('acp-chat-panel').evaluate((panel) => {
  const frame = panel.getBoundingClientRect();
  return ['acp-permission-reject', 'acp-permission-allow', 'acp-chat-composer', 'acp-chat-stop'].filter((id) => {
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
    const question = card.getByTestId('acp-permission-question');
    const body = card.getByTestId('acp-permission-body-scroll');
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
  const words = card.getByTestId('acp-permission-command-goes-on');
  await expect(words).toBeVisible();
  const allow = () => card.getByTestId('acp-permission-allow').boundingBox();
  const before = await allow();
  for (const part of ['acp-permission-question', 'acp-permission-body-scroll']) await card.getByTestId(part).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(words).toBeHidden();
  expect(await allow(), 'reading to the end moved Allow').toEqual(before);
  expect(await outOfReach(page)).toEqual([]);
});

const UNFIT = '# Plan\n\nNo contract at all.\n';

/** Holds the app's check of the page until `letGo`, by holding the one question it asks of Rust. */
async function holdPageCheck(page: Page) {
  await page.evaluate(() => {
    const host = window as unknown as { __readSourceText: (ask: { command: string }) => Promise<unknown>; __letPageCheckGo: () => void };
    const read = host.__readSourceText;
    const held = new Promise<void>((resolve) => { host.__letPageCheckGo = resolve; });
    host.__readSourceText = async (ask) => {
      if (ask.command === 'wiki_judge_page_write') await held;
      return read(ask);
    };
  });
  return () => page.evaluate(() => (window as unknown as { __letPageCheckGo: () => void }).__letPageCheckGo());
}

for (const size of WINDOWS) for (const [name, ask] of Object.entries<Ask>({
  'the page fits': { filePermission: true, permissionFile: 'wiki/architecture.md' },
  'the page has problems': { filePermission: true, permissionFile: 'wiki/plan.md', permissionText: UNFIT },
})) {
  test(`the page check answers without moving the answers when ${name} at ${size.width}×${size.height}`, async ({ page }) => {
    let letGo!: () => Promise<void>;
    const card = await openCard(page, ask, size, async () => { letGo = await holdPageCheck(page); });
    const line = card.getByTestId('acp-permission-page-verdict');
    await expect(line).toHaveAttribute('data-check', 'checking');
    const answers = () => card.evaluate((el) => ['acp-permission-reject', 'acp-permission-allow'].map((id) => {
      const { x, y, width, height } = el.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      return { x, y, width, height };
    }));
    const before = await answers();
    await letGo();
    await expect(line).toHaveAttribute('data-check', 'checked');
    expect(await answers()).toEqual(before);
    expect(await outOfReach(page)).toEqual([]);
  });
}
