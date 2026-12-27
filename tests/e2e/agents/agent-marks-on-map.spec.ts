import { expect, test, type Page } from '@playwright/test';

import { FRAME_INTERVAL_BUDGET_MS, PERF_BARS } from '../motion-sampler';
import { openMapWidth } from '../map-chat-door';
import { waitForMapStill } from '../settle';
import { agentTurnFolder, mcp, openAgentTurnMap } from './agent-turn-on-map';

/** What a turn must leave as the person had it: the address, the way back, the camera and the choice. */
const standing = (page: Page) => page.evaluate(() => ({
  address: location.href, back: history.length, camera: window.__atlasMap!.camera(), aim: window.__atlasMap!.cameraTarget!(),
  chosen: window.__atlasMap!.selection!(),
}));
const marks = (page: Page) => page.evaluate(() => window.__atlasMap!.agentMarks!());
const tag = (page: Page) => page.locator('[data-agent-tag][data-state="open"]');
const legend = (page: Page, shape: string) => page.locator(`[data-testid="topology-flat-key"] [data-key-shape="${shape}"]`);

/** A pause this long is the map at rest between two motions, not a late frame. */
const AT_REST_MS = 150;

/** How many frames the Flat map paints in `ms`, and the longest time between two of one motion. */
const paints = (page: Page, ms: number) => page.evaluate(({ span, rest }) => new Promise<{ count: number; longest: number }>((resolve) => {
  const drawn: number[] = [];
  const until = performance.now() + span;
  const look = () => {
    const dial = window.__atlasMap!.dial!() as { drawnAt?: number };
    if (dial.drawnAt !== undefined && dial.drawnAt !== drawn.at(-1)) drawn.push(dial.drawnAt);
    if (performance.now() < until) requestAnimationFrame(look);
    else resolve({ count: drawn.length - 1, longest: Math.max(0, ...drawn.slice(2).map((at, i) => at - drawn[i + 1]!).filter((gap) => gap < rest)) });
  };
  look();
}), { span: ms, rest: AT_REST_MS });

/** Zooms in on the far side of the map until `id` has left it, and says where it then lies. */
async function zoomPast(page: Page, id: string) {
  const canvas = (await page.locator('[data-testid="ontology-map-canvas"]').boundingBox())!;
  const box = { ...canvas, width: await openMapWidth(page) };
  const place = () => page.evaluate((wanted) => window.__atlasMap!.nodes().find((node) => node.id === wanted)!, id);
  const inside = (at: { x: number; y: number }) => at.x > 0 && at.y > 0 && at.x < box.width && at.y < box.height;
  const from = await place();
  await page.mouse.move(box.x + box.width * (from.x < box.width / 2 ? 0.75 : 0.25), box.y + box.height * (from.y < box.height / 2 ? 0.75 : 0.25));
  for (let turn = 0; turn < 20 && inside(await place()); turn += 1) {
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await waitForMapStill(page, { what: 'camera' });
  }
  return { box, gone: !inside(await place()) };
}

/** Waits until the map stopped painting: half a second of frames in a row drew nothing new. */
const waitForMapAtRest = (page: Page) => page.evaluate((frames) => new Promise<void>((resolve) => {
  let last: number | undefined;
  let quiet = 0;
  const look = () => {
    const { drawnAt } = window.__atlasMap!.dial!() as { drawnAt?: number };
    quiet = drawnAt === last ? quiet + 1 : 0;
    last = drawnAt;
    if (quiet >= frames) resolve();
    else requestAnimationFrame(look);
  };
  look();
}), 30);

/**
 * Keeps every notice of an outside change from now on, so one that left by itself still counts. A
 * later outside edit is told after any earlier change, which makes its notice the end of the wait.
 */
async function outsideNotices(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const said: string[] = [];
    (window as unknown as { __outsideNotices: string[] }).__outsideNotices = said;
    new MutationObserver((changes) => {
      for (const { type, target, addedNodes } of changes) {
        for (const node of type === 'characterData' ? [target] : addedNodes) {
          if (node.textContent?.includes('changed outside')) said.push(node.textContent);
        }
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  return () => page.evaluate(() => (window as unknown as { __outsideNotices: string[] }).__outsideNotices);
}

const TEAL = '#3fbfae';
const WHITE = '#ececf0';

test('a turn lights the map where it works and leaves the person\'s own place alone', async ({ page }) => {
  test.setTimeout(120_000);
  const files = agentTurnFolder();
  const turn = await openAgentTurnMap(page, { files, locale: 'en', width: 1728, height: 1084, ask: { slug: 'capabilities/billing-3', body: 'Billing step 3 charges once.' } });
  await turn.send('Fix the order steps.');
  await waitForMapStill(page);
  const before = await standing(page);

  await turn.call('r1', mcp('get_concept'), { slug: 'capabilities/orders-1' });
  await expect(tag(page)).toContainText('Reading');
  await expect.poll(async () => (await marks(page)).discs['capability:orders-1']?.core).toBe(WHITE);
  await expect(legend(page, 'agentNow')).toBeVisible();
  await expect(legend(page, 'agentRead')).toBeVisible();
  await expect(legend(page, 'agentChanged')).toHaveCount(0);
  await turn.call('r1', mcp('get_concept'), { slug: 'capabilities/orders-1' }, 'completed');
  await expect(tag(page)).toHaveCount(0);

  const thirty = ['orders', 'billing', 'shipping'].flatMap((domain) => Array.from({ length: 10 }, (_, i) => `capabilities/${domain}-${i + 2}`));
  await turn.call('r30', mcp('get_concepts'), { slugs: thirty });
  await expect(tag(page)).toContainText('Reading 30 concepts');
  await expect.poll(async () => Object.values((await marks(page)).discs).filter((disc) => disc.core === WHITE).length).toBeGreaterThanOrEqual(30);
  await turn.call('r30', mcp('get_concepts'), { slugs: thirty }, 'completed');

  await turn.call('e1', 'Edit src/orders/step-5.ts', { file_path: 'src/orders/step-5.ts' }, 'in_progress', 'edit');
  await expect(tag(page)).toContainText('step-5.ts');
  await turn.call('e1', 'Edit src/orders/step-5.ts', { file_path: 'src/orders/step-5.ts' }, 'completed', 'edit');
  await expect.poll(async () => (await marks(page)).discs['capability:orders-5']?.rim).toBe(TEAL);
  await expect(legend(page, 'agentChanged')).toBeVisible();

  await turn.call('f1', mcp('patch_concept'), { slug: 'capabilities/shipping-9' }, 'in_progress', 'edit');
  await turn.call('f1', mcp('patch_concept'), { slug: 'capabilities/shipping-9' }, 'failed', 'edit');

  await turn.harness.read(page);
  await turn.harness.wait(page);
  await expect(tag(page)).toContainText('Waiting for approval');
  await expect.poll(async () => (await marks(page)).circles.some((circle) => circle.px === 3)).toBe(true);
  // The ring has been to the failed call's concept and gone on, and a changed concept would stay teal.
  expect((await marks(page)).discs['capability:shipping-9']?.rim).not.toBe(TEAL);

  const during = await standing(page);
  expect(during).toEqual(before);
});

test('what the person chose stays chosen while an agent works elsewhere, and its marks outlast the turn', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084 });
  const box = (await page.locator('[data-testid="ontology-map-canvas"]').boundingBox())!;
  const at = await page.evaluate(() => window.__atlasMap!.nodes().find(({ id }) => id === 'capability:orders-3')!);
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection!().nodeId)).toBe('capability:orders-3');
  await turn.send('Fix a billing step.');
  await waitForMapStill(page);
  const before = await standing(page);

  await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'in_progress', 'edit');
  await turn.write({ 'capabilities/billing-2.md': `${agentTurnFolder()['capabilities/billing-2.md']}\nCharges once.\n` });
  await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'completed', 'edit');
  await expect.poll(async () => (await marks(page)).discs['capability:billing-2']?.rim).toBe(TEAL);
  await turn.harness.answer(page, 'Done.');
  await expect(tag(page)).toHaveCount(0);
  await expect.poll(async () => (await marks(page)).circles.length).toBe(0);
  expect((await marks(page)).discs['capability:billing-2']?.rim).toBe(TEAL);
  expect(await standing(page)).toEqual(before);

  await turn.send('Now something else.');
  await expect.poll(async () => Object.keys((await marks(page)).discs)).toEqual([]);
});

test('an Undo takes the mark of a change back, and says nothing of an outside edit', async ({ page }) => {
  test.setTimeout(120_000);
  const files = agentTurnFolder();
  const turn = await openAgentTurnMap(page, { files, locale: 'en', width: 1512, height: 982 });
  const told = await outsideNotices(page);
  await turn.send('Fix a billing step.');
  await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'in_progress', 'edit');
  await turn.write({ 'capabilities/billing-2.md': `${files['capabilities/billing-2.md']}\nCharges once.\n` });
  await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'completed', 'edit');
  await turn.harness.answer(page, 'Done.');
  await expect.poll(async () => (await marks(page)).discs['capability:billing-2']?.rim).toBe(TEAL);
  await expect(legend(page, 'agentChanged')).toBeVisible();

  await page.getByTestId('agent-undo-request-button').click();
  await expect.poll(async () => (await marks(page)).discs['capability:billing-2']).toBeUndefined();
  await expect(legend(page, 'agentChanged')).toHaveCount(0);
  await turn.harness.writeFiles(page, { 'capabilities/orders-9.md': `${files['capabilities/orders-9.md']}\nBy hand.\n` });
  await expect.poll(async () => (await told()).join()).toContain('orders step 9');
  expect((await told()).join()).not.toContain('billing');
});

test('a concept the person moved out of view is told at the edge toward it, and the map stays put', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1512, height: 982 });
  await turn.send('Read a step.');
  const { box, gone } = await zoomPast(page, 'capability:orders-1');
  expect(gone).toBe(true);
  const before = await standing(page);
  await turn.call('r', mcp('get_concept'), { slug: 'capabilities/orders-1' });
  const edge = page.locator('[data-agent-tag="edge"][data-state="open"]');
  await expect(edge).toContainText('orders step 1');
  const told = (await edge.boundingBox())!;
  expect(told.x).toBeGreaterThanOrEqual(box.x);
  expect(told.x + told.width).toBeLessThanOrEqual(box.x + box.width);
  expect(told.y).toBeGreaterThanOrEqual(box.y);
  expect(told.y + told.height).toBeLessThanOrEqual(box.y + box.height);
  expect(await standing(page)).toEqual(before);
});

for (const undoRefused of [false, true]) {
  test(`the agent's own write is no outside change ${undoRefused ? 'without' : 'with'} undo, and an edit after the turn is`, async ({ page }) => {
    const files = agentTurnFolder();
    const turn = await openAgentTurnMap(page, { files, locale: 'en', width: 1040, height: 720, undoRefused });
    const told = await outsideNotices(page);
    await turn.send('Fix a billing step.');
    await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'in_progress', 'edit');
    await turn.write({ 'capabilities/billing-2.md': `${files['capabilities/billing-2.md']}\nCharges once.\n` });
    await turn.call('w', mcp('patch_concept'), { slug: 'capabilities/billing-2' }, 'completed', 'edit');
    await expect.poll(async () => (await marks(page)).discs['capability:billing-2']?.rim).toBe(TEAL);

    await turn.harness.answer(page, 'Done.');
    await expect(page.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready');
    // The changes are listed once the turn's record closed; a turn without undo closes as it gets ready.
    if (!undoRefused) await expect(page.getByTestId('agent-undo-request-button')).toBeVisible();
    await turn.harness.writeFiles(page, { 'capabilities/orders-9.md': `${files['capabilities/orders-9.md']}\nBy hand.\n` });
    await expect.poll(async () => (await told()).join()).toContain('orders step 9');
    expect((await told()).join()).not.toContain('billing');
  });
}

test('an agent that thinks costs no paint, and one that reads stays within its budget', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084 });
  await turn.send('Read the billing steps.');
  await waitForMapAtRest(page);
  // The first read also brings the key its lines, which the names make room for.
  const first = paints(page, 4000);
  await turn.call('r1', mcp('get_concept'), { slug: 'capabilities/orders-1' });
  await turn.call('r1', mcp('get_concept'), { slug: 'capabilities/orders-1' }, 'completed');
  const opening = await first;
  test.info().annotations.push({ type: 'first read', description: `${opening.count} paints, longest ${Math.round(opening.longest)} ms` });
  if (PERF_BARS) expect(opening.longest).toBeLessThanOrEqual(FRAME_INTERVAL_BUDGET_MS);
  expect((await paints(page, 3000)).count).toBe(0);
  const reading = paints(page, 3000);
  await turn.call('r2', mcp('get_concept'), { slug: 'capabilities/billing-4' });
  await expect(tag(page)).toBeVisible();
  await turn.call('r2', mcp('get_concept'), { slug: 'capabilities/billing-4' }, 'completed');
  const { count, longest } = await reading;
  test.info().annotations.push({ type: 'one read', description: `${count} paints, longest ${Math.round(longest)} ms` });
  // That the mark was drawn coming in; how many frames that takes is the machine's speed.
  expect(count).toBeGreaterThan(1);
  expect(count).toBeLessThanOrEqual(48);
});

test('five reads in half a minute on two thousand concepts leave most frames unpainted', async ({ page }) => {
  test.setTimeout(180_000);
  const domains = Array.from({ length: 16 }, (_, i) => `area${i + 1}`);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(domains, 41), locale: 'en', width: 1728, height: 1084 });
  await turn.send('Read five areas.');
  await waitForMapAtRest(page);
  const half = paints(page, 30_000);
  for (let i = 0; i < 5; i += 1) {
    const slug = { slug: `capabilities/${domains[i * 3]}-${i + 1}` };
    await turn.call(`r${i}`, mcp('get_concept'), slug);
    // measurement window: how long a read takes is part of the load the half minute measures.
    await page.waitForTimeout(900);
    await turn.call(`r${i}`, mcp('get_concept'), slug, 'completed');
    // measurement window: the pause between reads is the load too, one read about every five seconds.
    await page.waitForTimeout(4500);
  }
  const { count, longest } = await half;
  test.info().annotations.push({ type: 'five reads', description: `${count} paints in 30 s, longest interval of a motion ${Math.round(longest)} ms` });
  expect(count).toBeGreaterThan(5);
  expect(count).toBeLessThanOrEqual(0.16 * 30 * 60);
  if (PERF_BARS) expect(longest).toBeLessThanOrEqual(FRAME_INTERVAL_BUDGET_MS);
});
