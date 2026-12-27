import { expect, test, type Locator, type Page } from '@playwright/test';

import { openLibraryWorkScenario } from '../library-work-harness';

const PAINT = `(el) => {
  const s = getComputedStyle(el);
  return [s.backgroundColor, s.borderColor, s.color, s.fontWeight].join('|');
}`;

const ANSWERS = ['task-review-correct', 'task-review-defer', 'talk-permission-reject', 'talk-permission-allow'] as const;

const TITLE_PATCH = {
  slug: 'capabilities/probe-delivery',
  expected_mtime: 1_727_000_000_000,
  frontmatter: { title: 'Probe delivery pipeline' },
};

function settle(locator: Locator) {
  return locator.evaluate((el) => Promise.all(
    (el.closest('[data-surface-state]') ?? el).getAnimations({ subtree: true }).map((animation) => animation.finished),
  ));
}

async function openTitlePatch(page: Page, size: { width: number; height: number }, reply: readonly string[] = []) {
  await page.setViewportSize(size);
  const harness = await openLibraryWorkScenario(page, { permissionKind: 'ontology-patch', permissionInput: TITLE_PATCH });
  await harness.read(page);
  if (reply.length > 0) {
    await harness.stream(page, reply, { perSecond: 200 });
    await expect.poll(async () => (await harness.streamed(page)).emitted).toBe(reply.length);
  }
  await harness.wait(page);
  const card = page.getByTestId('talk-permission-card');
  await expect(card).toBeVisible();
  await expect(card.locator('xpath=ancestor::*[@data-surface-state][1]')).toHaveAttribute('data-surface-state', 'entered');
  await settle(card);
  return { harness, card };
}

test('the write decision is painted unlike every decision that writes nothing', async ({ page }) => {
  const harness = await openLibraryWorkScenario(page, { permissionKind: 'ontology-patch' });
  await harness.read(page);
  await harness.wait(page);
  const card = page.getByTestId('talk-permission-card');
  await expect(card).toBeVisible();

  const allow = card.getByTestId('talk-permission-allow');
  const allowPaint = await allow.evaluate(new Function('el', `return (${PAINT})(el);`) as (el: SVGElement | HTMLElement) => string);

  for (const id of ['task-review-correct', 'task-review-defer', 'talk-permission-reject']) {
    const other = card.getByTestId(id);
    if ((await other.count()) === 0) continue;
    const paint = await other.evaluate(new Function('el', `return (${PAINT})(el);`) as (el: SVGElement | HTMLElement) => string);
    expect(paint, `${id} is painted exactly like the button that writes`).not.toBe(allowPaint);
  }
});

test('the keyboard opens on the card title, never on an answer', async ({ page }) => {
  const harness = await openLibraryWorkScenario(page, { permissionKind: 'ontology-patch' });
  await harness.read(page);
  await harness.wait(page);
  await expect(page.getByTestId('talk-permission-card')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? null)).toBe('talk-permission-title');
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
  expect(ANSWERS as readonly (string | null)[]).not.toContain(focused);
});

test('the value being written is in clear view at the smallest window, without opening Details', async ({ page }) => {
  const { card } = await openTitlePatch(page, { width: 1040, height: 720 });
  await expect(card.getByTestId('task-review-depth-summary')).toHaveAttribute('aria-checked', 'true');
  const value = card.getByTestId('task-review-value');
  await expect(value).toContainText('Probe delivery pipeline');
  const box = await page.evaluate(() => {
    const scroller = document.querySelector('[data-testid="talk-permission-body-scroll"]')!.getBoundingClientRect();
    const shown = document.querySelector('[data-testid="task-review-value"] dd')!.getBoundingClientRect();
    const fade = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tabbar-edge-fade'));
    return { top: shown.top, bottom: shown.bottom, scrollerTop: scroller.top, clearBottom: scroller.bottom - fade };
  });
  expect(box.top).toBeGreaterThanOrEqual(box.scrollerTop);
  expect(box.bottom, 'the written value sits under the scroller edge fade').toBeLessThanOrEqual(box.clearBottom);
});


test('a long name with no spaces wraps inside the narrowest card instead of running past its edge', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await page.addInitScript(() => localStorage.setItem('atlas.acp-chat.width', '344'));
  const slug = `capabilities/${'averyverylongcapabilityname'.repeat(3)}`;
  const harness = await openLibraryWorkScenario(page, { permissionKind: 'ontology-patch', permissionInput: { slug, body: 'New body' } });
  await harness.read(page);
  await harness.wait(page);
  const card = page.getByTestId('talk-permission-card');
  await expect(card.getByTestId('task-review-scope')).toContainText(slug);
  await settle(card);
  const past = await card.evaluate((box) => {
    const edge = box.getBoundingClientRect().right;
    return [...box.querySelectorAll('*')].filter((part) => part.getBoundingClientRect().right > edge || (part.matches('p, dd') && !part.matches('.sr-only') && part.scrollWidth > part.clientWidth + 1))
      .map((part) => part.textContent?.slice(0, 80));
  });
  expect(past, 'cut at the right edge').toEqual([]);
});
