import { expect, test, type Page } from '@playwright/test';

import { LARGER_TERMINAL_TEXT } from '../system-keys';

import { AGENT, arrive, heard, openTask, openTerminals, PLAIN, say, textSizeAt } from './terminal-fixture';

/** How every terminal looks: what only a drawn page with a real input method and real letters can show. */

const agentField = (page: Page) => page.getByTestId('work-agent').getByRole('textbox').first();

async function openTerminalSettings(page: Page): Promise<void> {
  await page.getByTestId('app-settings-trigger').locator('visible=true').first().click();
  await page.getByTestId('app-settings-nav-terminal').click();
  await expect(page.getByTestId('terminal-preview').locator('.xterm-screen')).toBeVisible();
}

/** Keeps a value as another window of Atlas or a press elsewhere does, with the keyboard still in the terminal. */
const keep = (page: Page, name: string, value: string) => page.evaluate(([key, kept]) => {
  localStorage.setItem(key, kept);
  window.dispatchEvent(new Event('ontology-atlas:preference-change'));
}, [`ontology-atlas:terminal-${name}:v1`, value] as const);

test('gives every open terminal and the next one the size made here, also after a restart, and takes it back', async ({ page }) => {
  await openTerminals(page, { count: 2 });
  await expect.poll(() => textSizeAt(page, 'work-agent', AGENT)).toBe(14);
  await agentField(page).focus();
  await page.keyboard.press(LARGER_TERMINAL_TEXT);
  await page.keyboard.press(LARGER_TERMINAL_TEXT);
  const offer = page.getByTestId('work-text-size');
  await expect(offer).toContainText('16 px in this terminal only');
  await expect.poll(() => textSizeAt(page, 'work-agent', AGENT)).toBe(16);
  expect(await textSizeAt(page, 'work-terminals', PLAIN), 'the terminal beside it stays').toBe(14);

  // Not taken, it leaves at the next key, and the next terminal opens at the usual size.
  await page.keyboard.press('KeyL');
  await expect(offer).toHaveCount(0);
  await openTask(page, 1);
  await expect.poll(() => textSizeAt(page, 'work-agent', 'agent-2')).toBe(14);

  await openTask(page, 0);
  await agentField(page).focus();
  await page.keyboard.press(LARGER_TERMINAL_TEXT);
  await page.keyboard.press(LARGER_TERMINAL_TEXT);
  await expect(offer).toContainText('18 px in this terminal only');
  await page.getByTestId('work-text-size-everywhere').click();
  await expect(offer).toContainText('Every terminal is 18 px now.');
  await expect.poll(() => textSizeAt(page, 'work-terminals', PLAIN)).toBe(18);
  await expect(agentField(page), 'the press leaves the keyboard in the terminal').toBeFocused();
  await page.getByTestId('work-text-size-undo').click();
  await expect.poll(() => textSizeAt(page, 'work-terminals', PLAIN)).toBe(14);
  await expect.poll(() => textSizeAt(page, 'work-agent', AGENT)).toBe(18);

  await page.getByTestId('work-text-size-everywhere').click();
  await openTask(page, 1);
  await expect.poll(() => textSizeAt(page, 'work-agent', 'agent-2')).toBe(18);
  await page.reload();
  await arrive(page);
  await expect.poll(() => textSizeAt(page, 'work-agent', AGENT)).toBe(18);
  expect((await heard(page)).typed, 'the program was typed nothing').toEqual({});
});

test('keeps a half-typed Korean syllable and everything a program prints through a new theme, font and size', async ({ page }) => {
  await openTerminals(page);
  await agentField(page).focus();
  const keys = await page.context().newCDPSession(page);
  const write = (text: string) => keys.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await write('ㅎ');
  await write('하');
  const syllable = page.getByTestId('work-agent').locator('.composition-view.active');
  await expect(syllable).toHaveText('하');

  const changes = [['theme', 'pine'], ['font', 'jetbrains-mono'], ['text-size', '18'], ['font', 'menlo'], ['theme', 'fog']] as const;
  let line = 0;
  for (const [name, value] of changes) {
    for (let count = 0; count < 40; count += 1) await say(page, AGENT, `line ${(line += 1)}\r\n`);
    await keep(page, name, value);
    await say(page, AGENT, `line ${(line += 1)}\r\n`);
    await expect(syllable).toHaveText('하');
  }
  expect((await heard(page)).typed, 'a change sends the program nothing').toEqual({});

  await write('한');
  await expect(syllable).toHaveText('한');
  await keys.send('Input.insertText', { text: '한' });
  await expect.poll(async () => (await heard(page)).typed).toEqual({ [AGENT]: '한' });

  // Every line printed is there: select from the first to the last and copy. Only a Mac has a key for all of it.
  const screen = page.getByTestId('work-agent').locator('.xterm-screen');
  const { width, height } = (await screen.boundingBox())!;
  const thumb = page.getByTestId('work-agent').locator('.scrollbar.vertical .slider');
  const atTheEnd = await thumb.evaluate((bar) => (bar as HTMLElement).style.top);
  for (let turn = 0; turn < 8; turn += 1) await page.keyboard.press('Shift+PageUp');
  await expect(thumb).toHaveCSS('top', '0px');
  await screen.click({ position: { x: 1, y: 8 } });
  for (let turn = 0; turn < 8; turn += 1) await page.keyboard.press('Shift+PageDown');
  await expect(thumb).toHaveCSS('top', atTheEnd);
  await screen.click({ position: { x: width - 2, y: height - 4 }, modifiers: ['Shift'] });
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.querySelector('[data-testid=work-agent] .xterm-helper-textarea')!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  });
  expect(copied.split('\n').map((text) => text.trim()).filter(Boolean)).toEqual(Array.from({ length: line }, (_, index) => `line ${index + 1}`));
});

test('shows each choice in the preview and in the terminals behind Settings at once', async ({ page }) => {
  await openTerminals(page, { output: 'ready\r\n' });
  await openTerminalSettings(page);
  const grounds = () => page.evaluate(() => ['work-agent', 'work-terminals', 'terminal-preview'].map((place) => getComputedStyle(document.querySelector(`[data-testid=${place}] .xterm-scrollable-element`)!).backgroundColor));
  await page.getByTestId('terminal-theme-pine').click();
  await expect.poll(grounds).toEqual(Array(3).fill('rgb(19, 31, 28)'));
  await page.getByRole('button', { name: 'Larger' }).click({ clickCount: 2 });
  await expect.poll(() => textSizeAt(page, 'work-agent', AGENT)).toBe(16);
  await expect.poll(() => textSizeAt(page, 'work-terminals', PLAIN)).toBe(16);
  expect((await heard(page)).typed).toEqual({});
});

test('copies what the mouse selects only while that is on, and never an empty selection', async ({ page }) => {
  await openTerminals(page, { output: 'refunds rounded down\r\n' });
  const screen = page.getByTestId('work-agent').locator('.xterm-screen');
  const drag = async (columns: number) => {
    const { x, y } = (await screen.boundingBox())!;
    await page.mouse.move(x + 1, y + 8);
    await page.mouse.down();
    await page.mouse.move(x + 1 + columns * 7, y + 8, { steps: 4 });
    await page.mouse.up();
  };
  await drag(7);
  expect((await heard(page)).copied, 'off, the clipboard stays as it was').toEqual([]);
  await openTerminalSettings(page);
  await page.getByTestId('terminal-copy-on-select').getByRole('radio', { name: 'On' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('app-settings-popover')).toHaveCount(0);
  await drag(7);
  await expect.poll(async () => (await heard(page)).copied).toEqual(['refunds']);
  await screen.click({ position: { x: 300, y: 200 } });
  expect((await heard(page)).copied).toEqual(['refunds']);
});

test('unfolds More where a search leads, and changes the rows and history of the terminals behind it', async ({ page }) => {
  await openTerminals(page);
  await openTerminalSettings(page);
  const more = page.getByTestId('terminal-more');
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  const rowHeight = (place: string) => page.getByTestId(place).locator('.xterm-screen').first().evaluate((screen) => {
    const rows = (screen.closest('.xterm') as HTMLElement).querySelectorAll('.xterm-rows > div').length;
    return rows ? screen.clientHeight / rows : screen.clientHeight;
  });
  const before = await rowHeight('work-agent');

  await page.getByTestId('app-settings-search').fill('scrollback');
  await page.locator('[data-setting-result="terminal-scrollback"]').click();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('terminal-scrollback')).toBeFocused();
  await expect(page.locator('[data-setting-id="terminal-scrollback"]')).toBeInViewport({ ratio: 1 });
  await page.getByTestId('terminal-line-spacing').getByRole('radio', { name: 'Wide' }).click();
  await expect.poll(() => rowHeight('work-agent')).not.toBe(before);
  await page.getByTestId('terminal-cursor').getByRole('radio', { name: 'Bar' }).click();

  await more.click();
  await expect(more.getByRole('img', { name: 'Changed' }), 'a fold says that something in it was changed').toBeVisible();
  await page.getByTestId('app-settings-nav-map').click();
  await page.getByTestId('app-settings-nav-terminal').click();
  await expect(more, 'folded each time the pane opens').toHaveAttribute('aria-expanded', 'false');
  expect((await heard(page)).typed).toEqual({});
});
