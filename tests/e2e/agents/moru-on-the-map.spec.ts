import { expect, test, type Page } from '@playwright/test';

import koMessages from '../../../messages/ko.json' with { type: 'json' };
import { fakeOperations } from '../fake-operations';
import { waitForAnimationsDone, waitForBoxStill, waitFrames } from '../settle';
import { agentTurnFolder, mcp, openAgentTurnMap, type AgentTurnMap } from './agent-turn-on-map';

const words = koMessages.agentTalk.permission;
const SPOT = { x: 760, y: 420 };

const openMap = (page: Page): Promise<AgentTurnMap> => openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'ko', width: 1040, height: 720 });
const him = (page: Page) => page.getByTestId('moru');
const panel = (page: Page) => page.getByTestId('agent-talk-panel');
const hide = (page: Page) => page.getByTestId('analysis-workbench-close').click();
const box = async (page: Page) => (await him(page).boundingBox())!;
interface Box { x: number; y: number; width: number; height: number }

const surface = (page: Page) => page.locator('[data-dock-frame="open"] [data-agent-dock-surface]');
const allowed = async (_page: Page, map: AgentTurnMap) => map.harness.agents.calls
  .filter((call) => call.method === 'answered' && call.params.answer.kind !== 'refuse');
const asksToRun = (page: Page, map: AgentTurnMap, input: Record<string, unknown>) =>
  map.harness.ask(page, { toolCallId: 'look', title: 'look', kind: 'execute', status: 'pending', rawInput: input });

/** What Rust says of a command is held until the returned release. */
async function holdCommandRead(page: Page): Promise<() => void> {
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  await fakeOperations(page, {
    work_status_command_line: async ({ command }) => {
      await released;
      return { line: { words: [command], full: command, description: null, scriptLines: null, kind: null }, push: null, whole: true };
    },
  });
  return release;
}

async function drop(page: Page, spot = SPOT) {
  const from = await box(page);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(spot.x, spot.y, { steps: 6 });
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

  // On a page he has a place of its own, so his place on the map is there again only on the map.
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page.getByTestId('library-page')).toBeVisible();
  await expect.poll(() => box(page)).not.toEqual(dropped);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('ontology-map-canvas')).toBeVisible();
  await expect.poll(() => box(page)).toEqual(dropped);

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
  expect(await allowed(page, map)).toHaveLength(1);
});

test('the card folds into him once it has stood, and comes back under the pointer, the Tab key and not by itself', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  await asksToRun(page, map, { command: 'ls docs' });
  const card = page.getByTestId('moru-request');
  const reject = card.getByRole('button', { name: words.reject });
  await expect(card).toBeVisible();
  // One turn of the wheel before its time and one after: the first folds nothing.
  await page.mouse.move(700, 300);
  await page.mouse.wheel(0, 4);
  await expect(card).toBeVisible();
  await expect(async () => {
    await page.mouse.wheel(0, 4);
    await expect(card).toHaveCount(0, { timeout: 200 });
  }).toPass({ timeout: 6_000 });
  await expect(page.getByTestId('moru-dot')).toBeVisible();

  const at = await box(page);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await expect(card).toBeVisible();
  await page.mouse.move(700, 300);
  await expect(card).toHaveCount(0);

  await him(page).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(him(page)).toBeFocused();
  await expect(card.getByTestId('moru-request-answers')).not.toHaveAttribute('inert');
  await page.keyboard.press('Tab');
  await expect(reject).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(him(page)).toBeFocused();
  await expect(card).toHaveCount(0);

  await page.keyboard.press('ControlOrMeta+j');
  await expect(panel(page).locator('[data-waits-for-person]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: words.reject })).toBeFocused();
  await page.keyboard.press('ControlOrMeta+j');
  await expect(him(page)).toBeVisible();
  await waitFrames(page, 30);
  await expect(card).toHaveCount(0);
});

test('nobody having put him elsewhere he stands on the title bar, and a concept\'s panel starts under it', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await waitForAnimationsDone(page.locator('body'));
  // The hit area is 4 wider and 6 taller than his body on each side.
  const body = async () => { const { x, y, width, height } = await box(page); return { right: x + width - 4, feet: y + height - 6 }; };
  expect(await body()).toEqual({ right: 1016, feet: 44 });

  await page.getByRole('treeitem', { name: /billing step 10/ }).click();
  const inspector = page.locator('[data-fixed-surface-role="selected-node-inspector"]');
  await expect(inspector).toBeVisible();
  await waitForAnimationsDone(page.locator('body'));
  await expect.poll(async () => Math.round((await inspector.boundingBox())!.y)).toBe(44 + 24);
  expect(await body()).toEqual({ right: 1016, feet: 44 });
});

test('put on one of the map\'s own controls he goes to his corner, and steps straight down into the head of the panel that opens there', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  const corner = await box(page);
  await drop(page);
  expect(await box(page)).not.toEqual(corner);
  const cameraButton = page.getByTestId('map-camera-line').getByRole('button').first();
  // The row slides to its place as the panel leaves; dropped where it was, he would stand on nothing.
  await waitForBoxStill(cameraButton);
  const line = (await cameraButton.boundingBox())!;
  await drop(page, { x: line.x + line.width / 2, y: line.y + line.height / 2 });
  await expect.poll(() => box(page)).toEqual(corner);
  await him(page).click();
  await expect(surface(page)).toBeVisible();
  expect(await page.getByTestId('moru-seated').boundingBox()).toEqual({ ...corner, y: corner.y + (63 - 44) });
  await page.getByTestId('moru-seated').click();
  await expect(him(page)).toBeVisible();
  expect(await box(page)).toEqual(corner);
});

test('he stands with the map until a screen that has no place for him takes its place', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await page.evaluate(() => {
    const root = document.documentElement;
    const tick = () => {
      const isMapOn = document.querySelector('canvas[data-surface-role="map-canvas"]') !== null;
      const isHeOn = document.querySelector('[data-testid="moru"]')?.checkVisibility({ opacityProperty: true }) ?? false;
      if (isMapOn !== isHeOn) root.dataset.stoodApart = isMapOn ? 'the map without him' : 'him without the map';
      if (isMapOn) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(him(page)).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveAttribute('data-stood-apart');
});

test('a press on the message box while the panel comes in keeps the panel, and the words typed go into it', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await drop(page);
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[data-testid="moru"]')!.click();
    return new Promise<void>((done) => requestAnimationFrame(() => {
      for (const animation of document.getAnimations()) if (!('animationName' in animation)) animation.playbackRate = 0.1;
      done();
    }));
  });
  await expect(page.getByTestId('moru-flight').locator('[data-moru-flight-cell]').first()).toBeAttached();
  const text = panel(page).getByRole('textbox');
  // It slides in from the window's edge, and a hand presses the part of it that shows.
  await expect(text).toBeInViewport({ ratio: 0.2 });
  await text.click({ force: true, position: { x: 8, y: 8 } });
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
  await drop(page);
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
  await expect(panel(page)).toHaveAttribute('data-talk-status', 'thinking');
});

test('while the command is read the card offers nothing, and its answers take no press as they come', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  const letRead = await holdCommandRead(page);
  await asksToRun(page, map, { command: 'ls docs' });
  const card = page.getByTestId('moru-request');
  await expect(card.getByTestId('moru-request-words')).toHaveText('ls docs');
  await expect(card.getByTestId('moru-request-answers').getByRole('button')).toHaveCount(0);
  const height = (await card.boundingBox())!.height;
  await page.evaluate((label) => {
    const seen = () => [...document.querySelectorAll<HTMLElement>('[data-testid="moru-request-answers"] button')].find((button) => button.textContent === label && button.checkVisibility({ visibilityProperty: true }));
    const press = () => { const button = seen(); if (button) button.click(); else requestAnimationFrame(press); };
    press();
  }, words.allowOnce);
  letRead();
  const allow = card.getByRole('button', { name: words.allowOnce });
  await expect(allow).toBeVisible();
  expect((await card.boundingBox())!.height).toBe(height);
  expect(await allowed(page, map)).toHaveLength(0);
  await allow.click();
  await expect(card).toBeHidden();
  expect(await allowed(page, map)).toHaveLength(1);
});

test('the card names the whole folder a command runs in, and none the agent did not name', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  const card = page.getByTestId('moru-request');
  await asksToRun(page, map, { command: 'ls docs', cwd: '/Users/person/other-repo/docs' });
  await expect(card).toContainText('/Users/person/other-repo/docs');
  await card.getByRole('button', { name: words.reject }).click();
  await expect(card).toBeHidden();
  await asksToRun(page, map, { command: 'ls docs' });
  await expect(card).toContainText('밝히지 않았어요');
  await expect(card).not.toContainText('launch');
});

test('a file request says what it would do to which file, and is answered in the panel', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 고쳐 줘');
  await hide(page);
  const file = 'docs/a-folder-with-a-long-name/another-folder/note-a.md';
  await map.harness.ask(page, { toolCallId: 'w', title: 'Write', kind: 'edit', status: 'pending', rawInput: { file_path: file, content: 'a' } });
  const card = page.getByTestId('moru-request');
  await expect(card).toContainText('note-a.md에 쓰려고 해요');
  await expect(card.getByTitle(file)).toBeVisible();
  await expect(card.getByRole('button', { name: words.allowOnce })).toHaveCount(0);
  await card.getByRole('button', { name: '대화 열기' }).click();
  await expect(panel(page)).toBeVisible();
});

test('a panel with a turn under way slides in too, and he lands in its head', async ({ page }) => {
  const map = await openMap(page);
  await map.send('주문을 살펴봐 줘');
  await hide(page);
  await expect(him(page)).toBeVisible();
  await drop(page);
  await waitForAnimationsDone(page.locator('body'));
  const seen = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-testid="moru"]')!.click();
    const lefts: number[] = [];
    let mover = '';
    for (let frame = 0; frame < 90; frame += 1) {
      await new Promise((done) => requestAnimationFrame(done));
      const open = document.querySelector('[data-dock-frame="open"] [data-agent-dock-surface]');
      if (open && getComputedStyle(open).visibility === 'visible') lefts.push(open.getBoundingClientRect().left);
      const { transform } = getComputedStyle(document.querySelector('[data-testid="moru-flight"] > div')!);
      if (transform !== 'none') mover = transform;
    }
    const at = new DOMMatrixReadOnly(mover);
    return { first: lefts[0]!, last: lefts.at(-1)!, offSeat: Math.hypot(at.m41 - (window.innerWidth - 50), at.m42 - 63) };
  });
  expect(seen.first).toBeGreaterThan(seen.last + 200);
  expect(seen.offSeat).toBeLessThan(3);
});

test('what stood on the screen at a resize does not move him from his place', async ({ page }) => {
  const resize = async () => {
    await page.setViewportSize({ width: 1040, height: 730 });
    await page.setViewportSize({ width: 1040, height: 720 });
    await waitForAnimationsDone(page.locator('body'));
  };
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  // Beside the map's own line, which stands elsewhere while the panel is open.
  await drop(page, { x: 900, y: 700 });
  const besideTheLine = await box(page);
  await him(page).click();
  await expect(surface(page)).toBeVisible();
  await resize();
  await hide(page);
  await expect(him(page)).toBeVisible();
  expect(await box(page)).toEqual(besideTheLine);

  await drop(page, { x: 890, y: 330 });
  const dropped = await box(page);
  await page.getByRole('treeitem', { name: /billing step 10/ }).click();
  await expect(page).toHaveURL(/billing-10/);
  await expect(page.locator('[data-fixed-surface-role="selected-node-inspector"]')).toBeVisible();
  await resize();
  expect(await box(page)).toEqual(dropped);
});

test('he never stands on the window\'s own buttons, dropped there or kept there', async ({ page }) => {
  const isClear = async () => {
    const cell = (await page.getByTestId('app-nav-rail-title-cell').boundingBox())!;
    const { x, y } = await box(page);
    expect(cell.height).toBeGreaterThan(0);
    expect(x >= cell.x + cell.width || y >= cell.y + cell.height).toBe(true);
  };
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await drop(page, { x: 30, y: 30 });
  await isClear();
  await page.setViewportSize({ width: 1040, height: 730 });
  await isClear();
});

test('at his largest he stands clear of every control in his first place, and beside his menu', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const chooseLargest = async () => {
    await him(page).click({ button: 'right' });
    await page.getByRole('menuitemradio', { name: '크게' }).click();
    const menu = (await page.getByTestId('moru-menu').boundingBox())!;
    expect(overlaps(await box(page), menu)).toBe(false);
    await page.keyboard.press('Escape');
  };
  await chooseLargest();
  const figure = await box(page);
  // The hit area is wider than what is drawn of him.
  const drawn = { x: figure.x + 4, y: figure.y + 6, width: figure.width - 8, height: figure.height - 12 };
  const covered = await page.evaluate((his) => {
    const steps = [0.02, 0.25, 0.5, 0.75, 0.98];
    const under = steps.flatMap((down) => steps.flatMap((right) => document.elementsFromPoint(his.x + his.width * right, his.y + his.height * down)));
    return under.filter((element) => element.matches('button:not([data-testid="moru"]), a[href], input')).map((element) => element.outerHTML.slice(0, 160));
  }, drawn);
  expect(covered).toEqual([]);
  await drop(page, { x: 1000, y: 690 });
  await chooseLargest();
});

test('off the screen he leaves one door to the talk', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await him(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: '모루를 화면에서 빼기' }).click();
  const door = page.getByTestId('moru-tile');
  await expect(door).toHaveText('대화');
  await expect(page.getByTestId('topology-vault-agent-toggle')).toHaveCount(0);
  await door.click();
  await expect(panel(page)).toBeVisible();
  await expect(door).toHaveAttribute('aria-expanded', 'true');
});

test('the key for the talk does nothing under an open dialog or a card being written', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await expect(him(page)).toBeVisible();
  await page.getByTestId('ontology-map-canvas').focus();
  await page.keyboard.press('Shift+?');
  const sheet = page.locator('[aria-modal="true"]');
  await expect(sheet).toBeVisible();
  await page.keyboard.press('Meta+j');
  await waitFrames(page, 10);
  await expect(page.locator('[data-dock-frame="open"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await page.getByTestId('ontology-map-canvas').focus();
  await page.keyboard.press('n');
  const title = page.getByTestId('create-node-title');
  await title.fill('환불 규칙');
  await page.keyboard.press('Meta+j');
  await waitFrames(page, 10);
  await expect(title).toHaveValue('환불 규칙');
  await expect(page.locator('[data-dock-frame="open"]')).toHaveCount(0);
});

test('the focus comes back to him from his card and his menu, and to his face once he is off', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  const card = page.getByTestId('moru-request');
  await asksToRun(page, map, { command: 'ls docs' });
  await expect(card.getByTestId('moru-request-answers')).not.toHaveAttribute('inert');
  await card.getByRole('button', { name: words.reject }).focus();
  await page.keyboard.press('Enter');
  await expect(him(page)).toBeFocused();
  await asksToRun(page, map, { command: 'ls src' });
  await expect(card.getByTestId('moru-request-words')).toHaveText('ls src');
  const putAway = card.getByRole('button', { name: '이 카드 치우기' });
  await putAway.focus();
  await expect(putAway).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(him(page)).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: '모루를 화면에서 빼기' }).press('Enter');
  await expect(page.getByTestId('moru-tile')).toBeFocused();
});

test('a panel the person hid stays hidden when a request waits and they come back to the map', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  await asksToRun(page, map, { command: 'ls docs' });
  await expect(page.getByTestId('moru-request')).toBeVisible();
  // On the Library he stands for the Library's own conversation, so Needs you says that the map's still waits.
  await page.getByTestId('app-nav-rail-item-library').click();
  await expect(page.getByTestId('library-page')).toBeVisible();
  await expect(page.getByTestId('moru-figure')).toHaveAttribute('data-moru-state', 'resting');
  await expect(page.getByTestId('moru-request')).toHaveCount(0);
  await expect(page.getByTestId('app-nav-rail-item-forYou')).toHaveAccessibleName(/1개/);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('moru-request')).toBeVisible();
  await expect(page.locator('[data-dock-frame="open"]')).toHaveCount(0);

  await page.getByTestId('app-nav-rail-item-forYou').click();
  await page.getByTestId('for-you-conversation').click();
  await expect(panel(page)).toBeVisible();
});

test('the card offers the same from its first frame to its last', async ({ page }) => {
  const map = await openMap(page);
  await map.send('문서를 봐 줘');
  await hide(page);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __cardSaid: string[] }).__cardSaid = seen;
    const look = () => {
      const card = document.querySelector('[data-testid="moru-request"]');
      const now = card ? [...card.querySelectorAll('[data-testid="moru-request-answers"] button')].filter((button) => button.checkVisibility({ visibilityProperty: true })).map((button) => button.textContent).join('|') : 'gone';
      if (seen.at(-1) !== now) seen.push(now);
    };
    look();
    // Every change, not every frame: a state shorter than a frame is one the person can press into.
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
  });
  const letRead = await holdCommandRead(page);
  await asksToRun(page, map, { command: 'ls docs' });
  const card = page.getByTestId('moru-request');
  await expect(card.getByTestId('moru-request-reading')).toHaveText('명령을 읽고 있어요');
  letRead();
  await card.getByRole('button', { name: words.reject }).click();
  await expect(card).toHaveCount(0);
  const said = () => page.evaluate(() => (window as unknown as { __cardSaid: string[] }).__cardSaid);
  const answers = `${words.reject}|${words.allowOnce}`;
  // Nothing while the command is read, and what was pressed until the card is gone.
  await expect.poll(said).toEqual(['gone', '', answers, 'gone']);
});

test('with him off the screen, Escape in the panel gives the focus back to his face', async ({ page }) => {
  await openMap(page);
  await hide(page);
  await him(page).click({ button: 'right' });
  await page.getByRole('menuitem', { name: '모루를 화면에서 빼기' }).click();
  const door = page.getByTestId('moru-tile');
  await door.click();
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('textbox').focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(door).toBeFocused();
});

test.describe('on a computer that never hid the panel', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('the talk stands open beside the map with no agent started, until it is hidden for good', async ({ page }) => {
    const map = await openAgentTurnMap(page, { files: agentTurnFolder(), locale: 'ko', width: 1040, height: 720, isChatOpened: false });
    await expect(surface(page)).toBeVisible();
    await expect(panel(page).getByTestId('talk-first-words')).toBeVisible();
    await panel(page).getByRole('textbox').click();
    expect(map.harness.agents.count('opened')).toBe(0);
    await map.send('주문을 살펴봐 줘');
    expect(map.harness.agents.count('opened')).toBe(1);
    await hide(page);
    await page.reload();
    await expect(him(page)).toBeVisible();
    await expect(surface(page)).toHaveCount(0);
  });
});
