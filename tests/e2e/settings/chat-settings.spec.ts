import { expect, test } from '@playwright/test';

import { openTalk, shopTalk } from '../work-talk-fixture';

const COMMAND_ENTER = process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter';

/** What only a drawn page with a real input method shows of the two chat settings. */

test('sends with the chosen key alone, and never with the Enter that finishes a syllable', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('atlas.chat.sendKey', 'command-enter'));
  await openTalk(page, { talk: shopTalk('en') });
  const box = page.getByTestId('talk-box-text');
  await expect(page.getByTestId('talk-box-hint')).toContainText('Enter for a new line');
  await box.pressSequentially('one');
  await page.keyboard.press('Enter');
  await page.keyboard.press('KeyT');
  await expect(box).toHaveValue('one\nt');

  const keys = await page.context().newCDPSession(page);
  await keys.send('Input.imeSetComposition', { text: '하', selectionStart: 1, selectionEnd: 1 });
  await page.keyboard.press(COMMAND_ENTER);
  await expect(box, 'the syllable is still being written').toHaveValue(/^one\nt하/);
  await keys.send('Input.insertText', { text: '하' });
  await expect(box).toHaveValue('one\nt하');

  await page.keyboard.press(COMMAND_ENTER);
  await expect(box).toHaveValue('');
});

test('gives the words and the box the chosen size at once, and nothing beside them', async ({ page }) => {
  await openTalk(page, { talk: shopTalk('en') });
  await expect(page.getByTestId('talk-person').last()).toBeVisible();
  await page.getByTestId('talk-box-text').fill('one\ntwo\nthree');
  const sizes = () => page.evaluate(() => ['[data-testid=talk-person]', '[data-testid=talk-box-text]', '[data-testid=work-row]'].map((place) => Math.round(Number.parseFloat(getComputedStyle(document.querySelector(place)!).fontSize) * 100) / 100));
  const heightOf = () => page.getByTestId('talk-box-text').evaluate((box) => box.clientHeight);
  const [words, written, beside] = await sizes();
  const height = await heightOf();
  await page.evaluate(() => {
    localStorage.setItem('atlas.chat.textSize', 'larger');
    window.dispatchEvent(new Event('ontology-atlas:preference-change'));
  });
  await expect.poll(sizes).toEqual([words, written].map((size) => Math.round(size! * 125) / 100).concat(beside!));
  await expect.poll(heightOf, 'the box is as high as its lines').toBeGreaterThan(height);
});
