import { expect, test, type Page } from '@playwright/test';
import ko from '../../../messages/ko.json' with { type: 'json' };
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { waitForMapSettled, waitForMapStill } from '../settle';

async function openMap(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installDesktopRailRuntime(page, { 'notes/audit.md': '# Inspection notes\nUncataloged document for the recovery target.\n' });
  await page.goto('/ko/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await waitForMapSettled(page);
}

test('keyboard focus stays visible across the canvas and related concept replacement, and search hands it on', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMap(page);
  await test.step('keyboard focus stays visible across the canvas and related concept replacement', async () => {
    const canvas = page.getByTestId('ontology-map-canvas');
    for (let i = 0; i < 50 && !(await canvas.evaluate(el => el === document.activeElement)); i += 1) await page.keyboard.press('Tab');
    await expect(canvas).toBeFocused();
    // Focus can land while the browser is still applying the canvas theme after hydration.
    // Wait for the painted ring rather than sampling the transient default outline.
    await expect.poll(async () => canvas.evaluate(el => parseFloat(getComputedStyle(el).outlineOffset))).toBeLessThan(0);
    const focus = await canvas.evaluate(el => {
      const s = getComputedStyle(el);
      return { visible: el.matches(':focus-visible'), style: s.outlineStyle, color: s.outlineColor, offset: parseFloat(s.outlineOffset) };
    });
    expect(focus.visible).toBe(true);
    expect(focus.style).toBe('solid');
    expect(focus.offset).toBeLessThan(0);
    // Prove painted pixels, not merely a focus class on a clipped outer ring.
    const screenshot = (await canvas.screenshot()).toString('base64');
    const pixels = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const probe = document.createElement('canvas');
      probe.width = image.width; probe.height = image.height;
      const ctx = probe.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      return [0.4, 0.5, 0.6].map(fraction => Array.from(ctx.getImageData(image.width - 1, Math.floor(image.height * fraction), 1, 1).data).slice(0, 3));
    }, screenshot);
    const ink = focus.color.match(/\d+/g)!.slice(0, 3).map(Number);
    for (const pixel of pixels) expect(ink.every((channel, i) => Math.abs(pixel[i] - channel) <= 4), 'canvas focus outline is clipped').toBe(true);
    // The walk lands on whatever the drawing puts beside it (a capability on the flat dial);
    // any concept with a related one will do.
    const panel = page.getByTestId('map-detail-panel');
    const relation = panel.locator('[data-datasheet-connection]').first();
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key);
      await waitForMapStill(page);
      if (await relation.isVisible().catch(() => false)) break;
    }
    await expect(panel).toHaveAttribute('data-selected-node-kind', /^(domain|capability|element)$/);
    await expect(relation).toBeVisible();
    const targetId = (await relation.getAttribute('data-datasheet-connection'))!;
    for (let i = 0; i < 50 && (await page.evaluate(() => document.activeElement?.getAttribute('data-datasheet-connection'))) !== targetId; i += 1) await page.keyboard.press('Tab');
    await expect(relation).toBeFocused();
    // Focus shows the row's recorded reason outside the list, the sentence its description carries;
    // a row with none opens no card. Its "No reason" mark tells it apart only in a list that mixes
    // rows with and without a reason; where none has one, the panel's judgment line counts them.
    const reasonId = await relation.getAttribute('aria-describedby');
    if (reasonId) {
      await expect(page.getByTestId('map-edge-hover-why')).toHaveText((await page.locator(`[id="${reasonId}"]`).textContent())!);
    } else if ((await relation.getAttribute('data-datasheet-domain-row')) === null) {
      await expect(page.getByTestId('map-edge-hover-card')).toHaveCount(0);
      const list = relation.locator('xpath=ancestor::ul[@data-reach-list][1]');
      const reasoned = await list.locator('[data-reach-row][aria-describedby], [data-reach-row][data-datasheet-domain-row]').count();
      const folded = await list.locator('[data-datasheet-group-overflow]').count();
      if (reasoned > 0) await expect(relation).toContainText(ko.analysisWorkbench.rationaleMissingShort);
      // A folded row could still carry a reason, so only a list shown whole proves it has none.
      else if (folded === 0) await expect(relation.locator('[data-reach-no-reason]')).toHaveCount(0);
    }
    await page.keyboard.press('Enter');
    await expect(panel).toHaveAttribute('data-selected-node-id', targetId);
    await expect(page.getByTestId('map-detail-panel-close')).toBeFocused();
    expect(await page.getByTestId('map-detail-panel-close').evaluate(el => el.matches(':focus-visible'))).toBe(true);
  });
  await test.step('search selection hands keyboard focus to the map, while cancellation returns to its opener', async () => {
    const trigger = page.getByTestId('topology-concept-search');
    await trigger.click();
    const search = page.getByRole('dialog', { name: '이 지도에서 검색' });
    await expect(search).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(search).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Meta+k');
    await expect(search).toBeVisible();
    await search.getByRole('combobox').fill('결제');
    await expect(search.locator('[role="option"][aria-selected="true"]')).toContainText('결제');
    await page.keyboard.press('Enter');
    await expect(search).toBeHidden();
    const canvas = page.getByTestId('ontology-map-canvas');
    await expect(canvas).toBeFocused();
    await expect(canvas).toHaveAttribute('data-keyboard-focus', 'true');
    // The chosen concept's own ring shows where the keyboard is; the frame round the map is for none chosen.
    const frame = () => canvas.evaluate(el => getComputedStyle(el).outlineStyle);
    expect(await frame()).toBe('none');
    const selected = () => page.evaluate(() => (window as unknown as { __atlasMap: { selection(): { nodeId: string | null } } }).__atlasMap.selection().nodeId);
    const original = await selected();
    expect(original).toBeTruthy();
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) {
      await page.keyboard.press(key);
      if ((await selected()) !== original) break;
    }
    await expect.poll(selected).not.toBe(original);
    await page.keyboard.press('Meta+k');
    await expect(search).toBeVisible();
    await expect(canvas).not.toHaveAttribute('data-keyboard-focus');
    await page.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await expect(canvas).toHaveAttribute('data-keyboard-focus', 'true');
    await page.keyboard.press('Escape');
    await expect.poll(selected).toBeNull();
    expect(await frame()).toBe('solid');
    const rect = (await canvas.boundingBox())!;
    await page.mouse.click(rect.x + 20, rect.y + rect.height - 20);
    await expect(canvas).not.toHaveAttribute('data-keyboard-focus');
    await trigger.click();
    await search.getByRole('combobox').fill('결제');
    const option = search.locator('[role="option"][aria-selected="true"]');
    await expect(option).toContainText('결제');
    await option.click();
    await expect(search).toBeHidden();
    await expect(canvas).toBeFocused();
    await expect(canvas).not.toHaveAttribute('data-keyboard-focus');
  });
});
