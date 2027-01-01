import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import { AXE_PATH } from '../axe-source-path';
import type { LibraryWorkHarness } from '../library-work-harness';
import { waitForAnimationsDone, waitForMapStill, waitFrames } from '../settle';
import {
  checkGrayArea,
  chooseConceptSet,
  CONNECTED_CODE,
  grayAreaCalls,
  grayAreaPanel,
  installGrayAreaHarness,
  openChangedPage,
  openGrayAreaPreview,
  setGrayArea,
} from './harness';

// The installed app's content security policy refuses the inline axe script this spec injects.
test.use({ bypassCSP: true });

const DOCUMENT = 'elements/retry-dispatch.md';
const press = (page: Page, name: string) => grayAreaPanel(page).getByRole('button', { name, exact: true }).click();
const prompts = async (page: Page, work: LibraryWorkHarness) =>
  (await work.snapshot(page)).calls.filter((call) => call.method === 'asked').length;
const title = (page: Page) => grayAreaPanel(page).getByRole('heading', { level: 2 });

/** Asks the agent about the finding on screen, and waits until the agent has the question. */
async function ask(page: Page, work: LibraryWorkHarness) {
  const before = await prompts(page, work);
  await press(page, 'Ask Claude Code');
  await press(page, 'Send');
  await expect(page.getByTestId('gray-area-run')).toHaveAttribute('data-state', 'running');
  await expect.poll(() => prompts(page, work)).toBe(before + 1);
}

test('reads no code before the press, then shows the sentence beside the code that changed after it', async ({ page }) => {
  await installGrayAreaHarness(page);
  await openGrayAreaPreview(page);
  await expect(page.getByTestId('gray-area-scope-preview')).toContainText(CONNECTED_CODE);
  expect(await grayAreaCalls(page, 'gray_area_evidence')).toBe(0);
  await press(page, 'Check');
  await expect(title(page)).toHaveText('4 parts to look at again in Retry dispatch');
  const row = page.getByTestId('gray-area-changed-source').first();
  await expect(row).toContainText('Passes the request to the local write-policy decision.');
  await expect(row).toContainText('Retry requests through one policy check');
  expect(await grayAreaCalls(page, 'gray_area_change')).toBe(0);

  await openChangedPage(page);
  await expect(title(page)).toHaveText('Retry dispatch');
  const finding = page.getByTestId('gray-area-finding');
  await expect(finding).toContainText('Document, written Sep 20');
  await expect(finding).toContainText('Code, changed 2 days later');
  await expect(page.getByTestId('gray-area-changed-code')).toContainText('+  return { canWrite: canWrite(request), request };');
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Back to the list' })).toBeFocused();
  await waitForAnimationsDone(grayAreaPanel(page));
  for (const [width, height] of [[1512, 950], [1040, 720]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => grayAreaPanel(page).evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      return Math.max(-box.left, box.right - innerWidth, -box.top, box.bottom - innerHeight);
    })).toBeLessThanOrEqual(0);
  }

  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(grayAreaPanel(page)).toHaveCount(0);
});

test('a question runs with the conversation closed, and its answer stands under the finding', async ({ page }) => {
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  await openChangedPage(page);
  await press(page, 'Ask Claude Code');
  await press(page, 'See the prompt');
  await expect(page.getByTestId('gray-area-exact-request')).toContainText('Retry requests through one policy check');
  expect(await prompts(page, work)).toBe(0);
  // Two presses in one frame are one question.
  await grayAreaPanel(page).getByRole('button', { name: 'Send', exact: true }).evaluate((send: HTMLElement) => { send.click(); send.click(); });
  await expect.poll(() => prompts(page, work)).toBe(1);
  await expect(page.getByTestId('analysis-workbench')).toHaveCount(0);
  await work.tool(page, { toolCallId: 'read-1', title: 'Read index.ts', kind: 'read', status: 'in_progress', rawInput: { file_path: `${CONNECTED_CODE}/src/retry/index.ts` } });
  const run = page.getByTestId('gray-area-run');
  await expect(run).toContainText('Claude Code is checking');
  await expect(run).toContainText('index.ts');

  // The other two answers stay open while it works, and another screen does not end it.
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Still right' })).toBeEnabled();
  await page.getByRole('link', { name: 'Git', exact: true }).click();
  await expect(page).toHaveURL(/\/git\//);
  await page.goBack();
  await expect(run).toHaveAttribute('data-state', 'running');
  await expect(title(page)).toHaveText('Retry dispatch');

  await work.answer(page, 'The first sentence still holds.');
  await expect(page.getByTestId('gray-area-answer')).toContainText('The first sentence still holds.');
  await expect(page.getByTestId('gray-area-answer')).toContainText('Nobody has checked this answer yet.');
  await expect(page.getByTestId('analysis-workbench')).toHaveCount(0);

  await ask(page, work);
  await work.answer(page, 'It still holds, asked again.');
  await expect(page.getByTestId('gray-area-answer')).toContainText('asked again');
  await press(page, 'Open the conversation');
  const dock = page.getByTestId('analysis-workbench');
  await expect(dock.getByRole('heading', { level: 2 })).toContainText('Retry dispatch');
  await expect(dock).toContainText('asked again');
  expect(await prompts(page, work)).toBe(2);
  expect((await work.snapshot(page)).files[DOCUMENT]).not.toContain('reviewed_at');
});

test('an answer the folder could not record is still said to be in the conversation', async ({ page }) => {
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  await openChangedPage(page);
  await setGrayArea(page, { refusal: { record: 'disk is full' } });
  await ask(page, work);
  await work.answer(page, 'It still holds.');
  await expect(page.getByTestId('gray-area-run')).toContainText('The answer is in the conversation.');
  await press(page, 'Open the conversation');
  await expect(page.getByTestId('analysis-workbench')).toContainText('It still holds.');
});

test('while one question runs, another finding says the agent is busy instead of offering Send', async ({ page }) => {
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  await openChangedPage(page);
  await ask(page, work);
  await press(page, 'Back to the list');
  await page.getByTestId('gray-area-missing-link').click();
  await press(page, 'Ask Claude Code');
  await expect(page.getByTestId('gray-area-ask')).toContainText('The current conversation is working');
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Send', exact: true })).toHaveCount(0);
  await work.answer(page, 'It still holds.');
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  expect(await prompts(page, work)).toBe(1);
});

test('Stop ends the question, and another can be asked', async ({ page }) => {
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  await openChangedPage(page);
  await ask(page, work);
  await press(page, 'Stop');
  await expect(page.getByTestId('gray-area-run')).toHaveAttribute('data-state', 'stopped');
  await expect(page.getByTestId('gray-area-run')).toContainText('Stopped. You can ask again.');
  await ask(page, work);
  await work.answer(page, 'It still holds.');
  await expect(page.getByTestId('gray-area-answer')).toContainText('It still holds.');
});

test('Edit opens the document in its editor, and Back returns to its page in the panel', async ({ page }) => {
  await installGrayAreaHarness(page);
  await checkGrayArea(page);
  await openChangedPage(page);
  for (const _time of ['first', 'second']) {
    await press(page, 'Edit');
    await expect(page.getByRole('textbox').filter({ hasText: 'Passes the request to the local write-policy decision.' })).toBeEditable();
    await page.goBack();
    await expect(page.getByTestId('gray-area-changed-code')).toBeVisible();
    await expect(title(page)).toHaveText('Retry dispatch');
  }
  expect(await grayAreaCalls(page, 'gray_area_evidence'), 'nothing was written, so nothing is read again').toBe(1);
});

test('Still right writes the review once, takes the row off, and Undo brings both back', async ({ page }) => {
  const work = await installGrayAreaHarness(page);
  const before = (await work.snapshot(page)).files[DOCUMENT]!;
  await checkGrayArea(page);
  const rows = page.getByTestId('gray-area-changed-source');
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  for (const _time of ['first', 'second']) {
    const writes = (await work.snapshot(page)).writes.filter((write) => write.relativePath === DOCUMENT).length;
    await openChangedPage(page);
    await grayAreaPanel(page).getByRole('button', { name: 'Still right' }).evaluate((button: HTMLElement) => { button.click(); button.click(); });
    await expect(rows).toHaveCount(0);
    await expect(title(page)).toHaveText('3 parts to look at again in Retry dispatch');
    const marked = await work.snapshot(page);
    expect(marked.files[DOCUMENT]).toMatch(/^reviewed_at: /m);
    expect(marked.writes.filter((write) => write.relativePath === DOCUMENT)).toHaveLength(writes + 1);
    await expect(undo, 'a double press is one review with one Undo').toHaveCount(1);
    await undo.click();
    await expect(rows).toHaveCount(1);
    await expect.poll(async () => (await work.snapshot(page)).files[DOCUMENT]).toBe(before);
    await expect(page.getByTestId('gray-area-stale'), 'the panel reads its own write back').toHaveCount(0);
  }
});

test('Undo brings the row back before its write is read back, and asks for no new check', async ({ page }) => {
  const work = await installGrayAreaHarness(page);
  const before = (await work.snapshot(page)).files[DOCUMENT]!;
  await checkGrayArea(page);
  const rows = page.getByTestId('gray-area-changed-source');
  for (const _time of ['first', 'second']) {
    await openChangedPage(page);
    const read = (await grayAreaCalls(page, 'gray_area_evidence')) + 1;
    await press(page, 'Still right');
    await expect(rows).toHaveCount(0);
    // The review was read back, so what the panel holds names the row no more.
    await expect.poll(() => grayAreaCalls(page, 'gray_area_evidence')).toBeGreaterThanOrEqual(read);
    await waitFrames(page);
    await setGrayArea(page, { held: true });
    await expect.poll(async () => (await work.snapshot(page)).files[DOCUMENT]).toMatch(/^reviewed_at: /m);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    // The reading of the Undo is held to the end of this: the row does not wait for it.
    await expect(rows).toHaveCount(1);
    await expect.poll(async () => (await work.snapshot(page)).files[DOCUMENT]).toBe(before);
    await setGrayArea(page, { held: false });
    await expect(title(page)).toHaveText('4 parts to look at again in Retry dispatch');
    await expect(page.getByTestId('gray-area-stale')).toHaveCount(0);
    await expect(grayAreaPanel(page).getByRole('button', { name: 'Check again' })).toHaveCount(0);
  }
});

test('leaving the map and coming back finds the panel as it was left', async ({ page }) => {
  await installGrayAreaHarness(page);
  await checkGrayArea(page);
  await page.getByTestId('gray-area-recorded-gap').first().click();
  await press(page, 'Hide');
  await expect(title(page)).toHaveText('3 parts to look at again in Retry dispatch');
  const away = async () => {
    await page.getByRole('link', { name: 'Git', exact: true }).click();
    await expect(page).toHaveURL(/\/git\//);
    await page.getByRole('link', { name: 'Map', exact: true }).click();
  };
  await away();
  await expect(title(page)).toHaveText('3 parts to look at again in Retry dispatch');
  await openChangedPage(page);
  await away();
  await expect(page.getByTestId('gray-area-changed-code')).toBeVisible();
  expect(await grayAreaCalls(page, 'gray_area_evidence')).toBe(1);
  await page.keyboard.press('Escape');
  await press(page, 'Show 1 hidden suggestion');
  await expect(title(page)).toHaveText('4 parts to look at again in Retry dispatch');
});

test('a press on Git taken back at once finds the map and its panel as they were', async ({ page }) => {
  await installGrayAreaHarness(page);
  await checkGrayArea(page);
  // Map is pressed in the task after Git's address is written, while the map still stands.
  await page.evaluate(async () => {
    const press = (id: string) => document.querySelector<HTMLElement>(`[data-testid="app-nav-rail-item-${id}"]`)!.click();
    press('git');
    do await new Promise((next) => setTimeout(next)); while (!/\/git\//.test(location.pathname));
    press('map');
  });
  await expect(page).toHaveURL(/\/topology\/\?p=elements%2Fretry-dispatch/);
  await expect(title(page)).toHaveText('4 parts to look at again in Retry dispatch');
});

test('a document that vanished meanwhile stops every answer, and a new check leaves it out', async ({ page }) => {
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  await checkGrayArea(page);
  await openChangedPage(page);
  // The page heard nothing of it: the watcher is late, so the press itself must find out.
  await setGrayArea(page, { current: false });
  await press(page, 'Still right');
  const stale = page.getByTestId('gray-area-stale');
  await expect(stale).toContainText('Check again to continue.');
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Edit' })).toHaveCount(0);
  expect((await work.snapshot(page)).files[DOCUMENT]).not.toContain('reviewed_at');

  await setGrayArea(page, { current: true, vanished: [DOCUMENT] });
  await stale.getByRole('button').click();
  await expect(page.getByTestId('gray-area-unavailable')).toHaveAttribute('data-failure', 'scope');
  await setGrayArea(page, { vanished: [] });
  await page.keyboard.press('Escape');
  await expect(grayAreaPanel(page)).toHaveCount(0);
});

test('the map keeps its corner controls until the panel reaches them', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  await installGrayAreaHarness(page, { concept: null });
  await page.goto('/en/topology/?guides=off&e2e=1');
  const words = (JSON.parse(readFileSync('messages/en.json', 'utf8')) as { constellations: { nameLabel: string; save: string } }).constellations;
  await chooseConceptSet(page, { ...words, name: 'Retries' }, ['Retry dispatch', 'Write policy']);
  await page.getByRole('button', { name: 'Find what the ontology misses', exact: true }).click();
  await press(page, 'Check');
  await expect(title(page)).toContainText('in Retries');
  const corner = page.locator('[data-map-corner="bottom-right"]');
  const fit = corner.getByRole('button').first();
  const apart = () => page.evaluate(() => {
    const panel = document.querySelector('[data-testid="gray-area-inspector"]')!.getBoundingClientRect();
    return panel.bottom <= document.querySelector('[data-map-corner="bottom-right"]')!.getBoundingClientRect().top;
  });
  await openChangedPage(page);
  await waitForAnimationsDone(grayAreaPanel(page));
  expect(await apart(), 'the page of one finding ends above the corner in this window').toBe(true);
  await expect(fit).toBeVisible();
  await press(page, 'Ask Claude Code');
  await press(page, 'See the prompt');
  await expect.poll(apart).toBe(false);
  await expect(fit, 'nothing of the corner shows through or takes focus behind the panel').toBeHidden();
  await press(page, 'Back to the list');
  await expect(fit).toBeVisible();
  await openChangedPage(page);
  await press(page, 'Ask Claude Code');
  await press(page, 'See the prompt');
  await expect(fit).toBeHidden();
  await press(page, 'Close check');
  await expect(fit).toBeVisible();
});

test('a prepared draft waits in the conversation unsent', async ({ page }) => {
  const work = await installGrayAreaHarness(page);
  await checkGrayArea(page);
  await page.getByTestId('gray-area-missing-link').click();
  await press(page, 'Ask Claude Code');
  await press(page, 'See the prompt');
  await press(page, 'Add draft to chat');
  await expect(page.getByRole('textbox', { name: 'Message' })).toContainText('Retry dispatch');
  await expect(page.getByTestId('gray-area-inspector')).toBeVisible();
  await page.getByTestId('talk-seated-detail').click();
  const detail = page.getByTestId('talk-seated-detail-text');
  await expect(detail).toContainText('grayAreaInvestigation:v1');
  await expect(detail).toContainText('Passes the request to the local write-policy decision.');
  expect(await prompts(page, work)).toBe(0);
  expect((await work.snapshot(page)).writes.filter((write) => write.relativePath.endsWith('.md'))).toHaveLength(0);
});

test('every step reads with nothing for axe to report', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installGrayAreaHarness(page, { runtimeIds: ['claude-acp'] });
  const audit = async (state: string) => {
    await waitForAnimationsDone(grayAreaPanel(page));
    await page.addScriptTag({ path: AXE_PATH });
    const result = await page.evaluate(async () => {
      const { axe } = window as unknown as { axe: { run(root: Document, options: unknown): Promise<{ passes: unknown[]; violations: unknown[] }> } };
      const { passes, violations } = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
      return { rulesPassed: passes.length, violations };
    });
    expect(result.rulesPassed, state).toBeGreaterThanOrEqual(15);
    expect(result.violations, state).toEqual([]);
  };
  await openGrayAreaPreview(page);
  await audit('first step');
  await press(page, 'Check');
  await page.getByTestId('gray-area-evidence').click();
  await expect(grayAreaPanel(page).getByRole('button', { name: 'Copy evidence' })).toBeVisible();
  await audit('list with its evidence open');
  await openChangedPage(page);
  await press(page, 'Ask Claude Code');
  await press(page, 'See the prompt');
  await audit('page with the question open');
});

test('Show on the map draws both concepts of a missing relation on the flat recorded path', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  await installGrayAreaHarness(page);
  await page.goto('/en/topology/?p=elements/retry-dispatch&view=hex&e2e=1&guides=off');
  await expect(page.getByTestId('hex-board-map')).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('atlas.appearance.hex-board'))).toBe('on');
  await checkGrayArea(page);
  await page.getByTestId('gray-area-missing-link').click();
  await press(page, 'Show on the map');
  await expect(page.getByTestId('topology-view-3d')).toHaveAttribute('data-map-view', 'flat');
  await expect(page.getByTestId('hex-board-map')).toHaveCount(0);
  const map = page.getByTestId('ontology-map');
  await expect(map).toHaveAttribute('data-map-lens', 'path');
  await expect(map).toHaveAttribute('data-path-node-count', '3');
  await expect(map).toHaveAttribute('data-path-edge-count', '2');
  await waitForMapStill(page);
  const shown = await page.evaluate(() => {
    const probe = window.__atlasMap!;
    const camera = probe.camera()!;
    return probe.nodes().filter((node) => node.label === 'Retry dispatch' || node.label === 'Write policy').map((node) =>
      !node.hidden && (node.alpha ?? 1) > 0.05 && node.x - node.radius >= 0 && node.x + node.radius <= camera.width && node.y - node.radius >= 0 && node.y + node.radius <= camera.height);
  });
  expect(shown).toEqual([true, true]);
  await expect(title(page), 'the panel stays on the finding').toHaveText('Retry dispatch');
  await expect.poll(() => page.evaluate(() => ({ view: new URLSearchParams(location.search).get('view'), saved: localStorage.getItem('atlas.appearance.hex-board') }))).toEqual({ view: null, saved: 'off' });
});

test('a prepared draft in Korean leads with both names, keeps its evidence folded, and loses its topic when cleared', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 949 });
  const work = await installGrayAreaHarness(page, { runtimeIds: ['claude-acp', 'codex-acp'], locale: 'ko' });
  await checkGrayArea(page);
  await page.getByTestId('gray-area-missing-link').click();
  await press(page, 'Claude Code에게 묻기');
  await press(page, '보낼 프롬프트 보기');
  await press(page, '대화에 초안 넣기');
  const dock = page.getByTestId('analysis-workbench');
  const heading = dock.getByRole('heading', { level: 2 });
  await expect(heading).toContainText('재시도 전달');
  await expect(heading).toContainText('쓰기 권한 규칙');
  const composer = page.getByRole('textbox', { name: '메시지', exact: true });
  await expect(composer).toContainText('재시도 전달');
  await expect(composer).toContainText('쓰기 권한 규칙');
  await expect(composer).not.toContainText('grayAreaInvestigation:v1');
  await expect(page.getByTestId('talk-suggestions')).toHaveCount(0);
  await expect(page.getByTestId('talk-starting-suggestions')).toHaveCount(0);
  await waitForAnimationsDone(dock);
  await page.getByTestId('talk-seated-detail').click();
  const detail = page.getByTestId('talk-seated-detail-text');
  await expect(detail).toContainText('grayAreaInvestigation:v1');
  await expect(detail).toContainText('bodyDigest');
  await composer.fill('제가 고친 조사 질문이에요');
  await page.getByTestId('talk-runtime').click();
  await page.getByRole('group', { name: 'Codex', exact: true }).getByRole('option').first().click();
  await expect(composer).toHaveText('제가 고친 조사 질문이에요');
  await expect(heading).toContainText('재시도 전달');
  await composer.fill('');
  await expect(heading).not.toContainText('쓰기 권한 규칙');
  await page.getByTestId('talk-runtime').click();
  await page.getByRole('group', { name: 'Claude Code', exact: true }).getByRole('option').first().click();
  await expect(composer).toHaveText('');
  await expect(heading).not.toContainText('쓰기 권한 규칙');
  await composer.fill('다른 질문을 준비해요');
  await expect(heading).not.toContainText('쓰기 권한 규칙');
  expect(await prompts(page, work)).toBe(0);
});
