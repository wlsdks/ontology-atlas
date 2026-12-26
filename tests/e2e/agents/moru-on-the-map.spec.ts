import { expect, test, type Page } from '@playwright/test';

import koMessages from '../../../messages/ko.json' with { type: 'json' };
import { agentTurnFolder, mcp, openAgentTurnMap, type AgentTurnMap } from './agent-turn-on-map';

const words = koMessages.acpChat.permission;
const SPOT = { x: 760, y: 420 };

const openMap = (page: Page): Promise<AgentTurnMap> => openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'ko', width: 1040, height: 720 });
const him = (page: Page) => page.getByTestId('moru');
const panel = (page: Page) => page.getByTestId('acp-chat-panel');
const hide = (page: Page) => page.getByTestId('analysis-workbench-close').click();
const box = async (page: Page) => (await him(page).boundingBox())!;
async function drop(page: Page) {
  const from = await box(page);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(SPOT.x, SPOT.y, { steps: 6 });
  await page.mouse.up();
}

test('he stays where he was dropped, through a turn, a concept panel, another screen and a reload', async ({ page }) => {
  const map = await openMap(page);
  await map.send('주문을 살펴봐 줘');
  await hide(page);
  await expect(him(page)).toBeVisible();
  await drop(page);
  const dropped = await box(page);
  expect(Math.abs(dropped.x + dropped.width / 2 - SPOT.x)).toBeLessThan(40);

  const address = page.url();
  await map.call('read', mcp('get_concept'), { slug: 'capabilities/orders-1' });
  await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'working');
  await map.harness.answer(page, '주문은 세 단계예요.');
  await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'done');
  expect(await box(page)).toEqual(dropped);
  expect(page.url(), 'a turn moved the screen').toBe(address);

  await page.getByRole('treeitem', { name: /billing step 10/ }).click();
  await expect(page).toHaveURL(/billing-10/);
  expect(await box(page)).toEqual(dropped);

  await page.getByTestId('app-nav-rail-item-git').click();
  await expect(him(page)).toHaveCount(0);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(him(page)).toBeVisible();
  expect(await box(page)).toEqual(dropped);

  await page.reload();
  await expect(him(page)).toBeVisible();
  await expect.poll(() => box(page)).toEqual(dropped);
});

test('two presses on Allow once send one answer', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  await map.harness.ask(page, { toolCallId: 'look', title: 'ls docs', kind: 'execute', status: 'pending', rawInput: { command: 'ls docs' } });
  const card = page.getByTestId('moru-request');
  await expect(card).toBeVisible();
  await expect(card.getByTestId('moru-request-words')).toHaveText('ls docs');
  const allow = card.getByRole('button', { name: words.allowOnce });
  await expect(allow).toBeVisible();
  await allow.dblclick();
  await expect(card).toBeHidden();
  const answers = (await map.harness.snapshot(page)).calls.filter(({ method, params }) => method === 'acp_send' && /optionId\W+allow/.test(JSON.stringify(params ?? '')));
  expect(answers).toHaveLength(1);
});

test('a press on the message box while the panel comes in keeps the panel, and the words typed go into it', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="moru"]')!.click();
    return new Promise<void>((done) => requestAnimationFrame(() => {
      for (const animation of document.getAnimations()) if (!('animationName' in animation)) animation.playbackRate = 0.1;
      done();
    }));
  });
  await expect(page.getByTestId('moru-flight').locator('[data-moru-flight-cell]').first()).toBeAttached();
  const text = panel(page).getByRole('textbox');
  await text.click({ force: true });
  await page.keyboard.type('안녕');
  await expect(text).toHaveValue('안녕');
  await expect(page.locator('[data-dock-frame="open"]')).toHaveCount(1);
  await expect(page.getByTestId('moru-flight').locator('[data-moru-flight-cell]')).toHaveCount(0, { timeout: 10_000 });
  await expect(panel(page)).toBeVisible();
});

test('a press on him on his way turns him round', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="moru"]')!.click();
    return new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
      document.querySelector('[data-testid="moru-flight"] > div')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      done();
    })));
  });
  await expect(him(page)).toBeVisible();
  await expect(page.locator('[data-dock-frame="open"]')).toHaveCount(0);
});

test('standing still he asks for no frame', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  const asked = await page.evaluate(async () => {
    const own = window.requestAnimationFrame.bind(window);
    const frames = (count: number) => new Promise<void>((done) => {
      const next = (left: number) => (left === 0 ? done() : void own(() => next(left - 1)));
      next(count);
    });
    // The map comes to rest first; what is counted after is his.
    for (let quiet = 0, seen = 0; quiet < 60;) {
      window.requestAnimationFrame = (callback) => { seen += 1; return own(callback); };
      await frames(1);
      quiet = seen === 0 ? quiet + 1 : 0;
      seen = 0;
    }
    let count = 0;
    window.requestAnimationFrame = (callback) => { count += 1; return own(callback); };
    await frames(20);
    window.requestAnimationFrame = own;
    const his = document.getAnimations().filter((animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      return animation.playState === 'running' && target?.closest('[data-testid^="moru"]');
    }).length;
    return { count, his };
  });
  expect(asked).toEqual({ count: 0, his: 0 });
});

test('hiding ends nothing that runs', async ({ page }) => {
  const map = await openMap(page);
  await map.send('주문을 살펴봐 줘');
  const before = (await map.harness.snapshot(page)).calls.length;
  await hide(page);
  await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'working');
  const after = (await map.harness.snapshot(page)).calls.slice(before).map(({ method }) => method);
  expect(after.filter((method) => /cancel|close|stop/.test(method))).toEqual([]);
  await him(page).click();
  await expect(panel(page)).toHaveAttribute('data-acp-status', 'thinking');
});
