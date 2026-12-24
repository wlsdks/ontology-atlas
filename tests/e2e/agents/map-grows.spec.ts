import { expect, test, type Page } from '@playwright/test';

import '../atlas-map-probe';
import { waitForMapStill } from '../settle';
import { agentTurnFolder, mcp, openAgentTurnMap } from './agent-turn-on-map';

/**
 * A map that grows while it is open: what a save adds grows out of its domain, what it removes stays
 * a moment as an outline, and nothing the person already saw moves.
 */

const REFUNDS = 'capability:refunds';
const capability = (slug: string, title: string, domain: string, fields = '') =>
  ({ [`capabilities/${slug}.md`]: `---\nslug: capabilities/${slug}\nkind: capability\ntitle: ${title}\ndomain: domains/${domain}\n${fields}---\n\n${title}.\n` });
const refunds = (fields = '') => capability('refunds', 'Refund a charge', 'billing', fields);

type Places = Record<string, { x: number; y: number }>;
const places = (page: Page): Promise<Places> => page.evaluate(() => Object.fromEntries(window.__atlasMap!.nodes().map(({ id, x, y }) => [id, { x, y }])));
const standing = (page: Page) => page.evaluate(() => ({
  camera: window.__atlasMap!.camera(), aim: window.__atlasMap!.cameraTarget!(), chosen: window.__atlasMap!.selection!(),
  address: location.href, focus: document.activeElement?.tagName,
}));
const movedOf = (before: Places, after: Places) => Object.keys(before).filter((id) => after[id] && Math.hypot(after[id].x - before[id]!.x, after[id].y - before[id]!.y) > 0.5);
const arrivals = (page: Page) => page.evaluate(() => window.__atlasMap!.arrivals!());

/** Watches every painted frame from now on: the farthest any concept strayed, and the sizes and reaches it drew. */
async function watch(page: Page) {
  await page.evaluate(() => {
    const start = new Map(window.__atlasMap!.nodes().map((node) => [node.id, node]));
    const seen = { painted: 0, strayed: 0, sizes: {} as Record<string, number[]>, reaches: [] as number[], outlines: 0 };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    let last: number | undefined;
    const look = () => {
      const { drawnAt } = window.__atlasMap!.dial!() as { drawnAt?: number };
      if (drawnAt !== last) {
        last = drawnAt;
        seen.painted += 1;
        for (const { id, x, y } of window.__atlasMap!.nodes()) {
          const from = start.get(id);
          if (from) seen.strayed = Math.max(seen.strayed, Math.hypot(x - from.x, y - from.y));
        }
        const drawn = window.__atlasMap!.arrivals!();
        for (const [id, size] of Object.entries(drawn.sizes)) (seen.sizes[id] ??= []).push(size);
        seen.reaches.push(...drawn.relations.map(({ reach }) => reach));
        seen.outlines = Math.max(seen.outlines, drawn.outlines.length);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  return () => page.evaluate(() => (window as unknown as { __seen: { painted: number; strayed: number; sizes: Record<string, number[]>; reaches: number[]; outlines: number } }).__seen);
}

/** Every colour of the last saves has gone. */
const waitUntilOver = (page: Page) => expect.poll(async () => {
  const { lines, relations, gone, outlines } = await arrivals(page);
  return lines.length + relations.length + gone.length + outlines.length;
}, { timeout: 15_000 }).toBe(0);

test('a concept, a relation and a removal show themselves while every other concept, the camera and the choice stay', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084 });
  await turn.send('Add refunds.');
  await waitForMapStill(page);
  const before = await standing(page);
  const seen = await watch(page);

  await turn.call('a', mcp('add_concept'), { slug: 'capabilities/refunds' }, 'in_progress', 'edit');
  await turn.write(refunds());
  await turn.call('a', mcp('add_concept'), { slug: 'capabilities/refunds' }, 'completed', 'edit');
  await expect.poll(async () => (await seen()).sizes[REFUNDS]?.at(-1)).toBe(1);
  const sizes = (await seen()).sizes[REFUNDS]!;
  expect(sizes.some((size) => size > 0 && size < 1), 'the disc is seen on its way in').toBe(true);

  await turn.write(refunds('depends_on: [capabilities/orders-3]\n'));
  await expect.poll(async () => (await seen()).reaches.at(-1)).toBe(1);
  expect((await seen()).reaches.some((reach) => reach > 0 && reach < 1), 'the relation is seen on its way').toBe(true);

  // The person's own editor, not the agent's turn.
  await turn.harness.writeFiles(page, { 'capabilities/refunds.md': null });
  await expect.poll(async () => (await seen()).outlines).toBeGreaterThan(0);
  expect((await seen()).strayed).toBeLessThan(0.5);
  expect(await standing(page)).toEqual(before);
});

test('ten concepts in one save arrive as one wave, and the map then paints nothing', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084 });
  await waitForMapStill(page);
  const seen = await watch(page);
  const ten = Array.from({ length: 10 }, (_, i) => `new-${i}`);
  await turn.harness.writeFiles(page, Object.assign({}, ...ten.map((slug, i) => capability(slug, `New step ${i + 1}`, 'shipping'))));
  await expect.poll(async () => (await arrivals(page)).lines.length).toBe(10);
  await waitUntilOver(page);
  const after = await seen();
  expect(after.strayed).toBeLessThan(0.5);
  for (const slug of ten) expect(after.sizes[`capability:${slug}`]?.at(-1), slug).toBe(1);

  await waitForMapStill(page);
  const painted = await page.evaluate(() => new Promise<number>((resolve) => {
    const { painted } = (window as unknown as { __seen: { painted: number } }).__seen;
    let left = 60;
    const look = () => { left -= 1; if (left > 0) requestAnimationFrame(look); else resolve((window as unknown as { __seen: { painted: number } }).__seen.painted - painted); };
    requestAnimationFrame(look);
  }));
  expect(painted, 'frames painted over sixty of the screen').toBe(0);
});

test('a map opened again after a save shows the new concept without replaying it', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084 });
  await waitForMapStill(page);
  await page.getByRole('link', { name: 'Wiki', exact: true }).first().click();
  await expect(page.locator('[data-testid="ontology-map-canvas"]')).toHaveCount(0);
  await turn.harness.writeFiles(page, refunds());
  await page.goBack();
  await expect.poll(() => page.evaluate((id) => window.__atlasMap?.nodes().some((node) => node.id === id) ?? false, REFUNDS), { timeout: 20_000 }).toBe(true);
  expect(await arrivals(page)).toMatchObject({ lines: [], relations: [], outlines: [] });
});

test('reduced motion shows the new concept in place at once', async ({ page }) => {
  test.setTimeout(120_000);
  const turn = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'en', width: 1728, height: 1084, reducedMotion: true });
  await waitForMapStill(page);
  const seen = await watch(page);
  await turn.harness.writeFiles(page, refunds());
  await expect.poll(async () => (await seen()).sizes[REFUNDS]?.length ?? 0).toBeGreaterThan(0);
  await waitUntilOver(page);
  const after = await seen();
  expect(new Set(after.sizes[REFUNDS])).toEqual(new Set([1]));
  expect(after.strayed).toBeLessThan(0.5);
});

test('a domain left without room settles alone, once the turn is over', async ({ page }) => {
  test.setTimeout(120_000);
  const files = agentTurnFolder();
  const turn = await openAgentTurnMap(page, { files, locale: 'en', width: 1728, height: 1084 });
  await turn.send('Name every file of the first billing step.');
  await waitForMapStill(page);
  const before = await places(page);

  const parts = Array.from({ length: 60 }, (_, i) => `elements/part-${i}`);
  await turn.write({
    ...Object.fromEntries(parts.map((slug) => [`${slug}.md`, `---\nslug: ${slug}\nkind: element\ntitle: ${slug.slice(9)}\n---\n`])),
    'capabilities/billing-1.md': files['capabilities/billing-1.md']!.replace('elements: [', `elements: [${parts.join(', ')}, `),
  });
  await expect.poll(async () => Object.keys(await places(page)).length).toBe(Object.keys(before).length + parts.length);
  await waitUntilOver(page);
  const crowded = await places(page);
  expect(movedOf(before, crowded), 'moved while the turn runs').toEqual([]);

  await turn.harness.finish(page);
  await expect.poll(async () => movedOf(crowded, await places(page)).length).toBeGreaterThan(0);
  await waitForMapStill(page);
  const settled = movedOf(crowded, await places(page));
  expect(settled.filter((id) => !id.includes('billing') && !id.includes('part-'))).toEqual([]);
});
