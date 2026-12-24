import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, readDesktopFile, removeDesktopFile, writeDesktopFile } from '../desktop-rail-arrival-harness';
import type {} from '../atlas-map-probe';
import { waitForAnimationsDone, waitForMapStill } from '../settle';
import { activeTestId } from './map-canvas-interaction-harness';

let uids = 0;
const concept = (path: string, kind: string, title: string, extra: string[] = [], body = `${title} is described here.`) => [
  `${path}.md`,
  // A write by hand is held to the document's uid, so each seeded one has its own.
  ['---', `uid: 11111111-1111-4111-8111-${String(++uids).padStart(12, '0')}`, `kind: ${kind}`, `slug: ${path}`, `title: ${title}`, ...extra, '---', '', body, ''].join('\n'),
];
const README = ['README.md', '---\nkind: vault-readme\ntitle: Read me\n---\n\n# Read me\n'];
const LONG = Array.from({ length: 24 }, (_, index) => `Paragraph ${index + 1} says how the team keeps its promise when a step fails halfway through.`).join('\n\n');

const SHOP = Object.fromEntries([
  concept('shop', 'project', 'Shop', ['domains: [domains/orders]']),
  concept('domains/orders', 'domain', 'Orders'),
  concept('capabilities/checkout', 'capability', 'Checkout', ['domain: domains/orders', 'elements: [elements/pay-api]']),
  concept('capabilities/refunds', 'capability', 'Refunds', ['domain: domains/orders', 'dependencies: [capabilities/checkout]']),
  concept('elements/pay-api', 'element', 'Pay API', ['path: src/pay.ts', 'dependencies: [capabilities/refunds]'], LONG),
  README,
]) as Record<string, string>;

async function openFolder(page: Page, files: Record<string, string>) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true, writable: true });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
}

async function select(page: Page, title: string) {
  const search = page.getByTestId('topology-index-search');
  await search.fill(title);
  await page.getByTestId('topology-index-row').filter({ hasText: title }).first().click();
  await expect(page.getByTestId('map-detail-panel')).toHaveAttribute('data-selected-node-title', title, { timeout: 15_000 });
  await search.fill('');
}

test('a person without an agent makes the first project from the start screen, and the map draws it alone', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, { 'notes.md': '# Notes\n' });
  await expect(page.getByTestId('map-start')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __toasts: string[] }).__toasts = seen;
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('[data-sonner-toast]')) seen.push(toast.textContent ?? '');
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await page.getByTestId('map-start-by-hand').click();
  await expect(page.getByTestId('create-node-form')).toHaveAttribute('data-create-kind', 'project');
  await page.getByTestId('create-node-title').fill('Shop');
  await page.getByTestId('create-node-title').press('Enter');
  await expect(page.getByTestId('map-detail-panel')).toHaveAttribute('data-selected-node-title', 'Shop', { timeout: 15_000 });
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __atlasMap?: { nodes: () => { label: string }[] } }).__atlasMap?.nodes().map((node) => node.label)))
    .toEqual(['Shop']);
  const toasts = await page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);
  expect(toasts.join('\n')).toContain('Created “Shop”');
  expect(toasts.join('\n')).not.toContain('not found');
});

test('adding inside a capability, searching from the relation editor, and leaving each layer keep the place', async ({ page }) => {
  test.setTimeout(120_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Checkout');
  const panel = page.getByTestId('map-detail-panel');
  await expect(panel.getByTestId('map-detail-panel-inside')).toHaveText('Inside the Orders domain');

  await test.step('a component added from a capability goes inside it', async () => {
    await panel.getByTestId('map-detail-panel-edit-menu-trigger').click();
    await page.getByTestId('map-detail-panel-action-create-linked').click();
    await expect(page.getByTestId('create-node-form')).toHaveAttribute('data-create-kind', 'element');
    await page.getByTestId('create-node-title').fill('Cart');
    await page.getByTestId('create-node-title').press('Enter');
    await expect.poll(() => readDesktopFile(page, 'capabilities/checkout.md'), { timeout: 15_000 }).toContain('elements/cart');
  });

  await test.step('a removed relation comes back with Undo, and each Escape leaves one layer', async () => {
    await select(page, 'Refunds');
    const before = await readDesktopFile(page, 'capabilities/refunds.md');
    await panel.getByTestId('map-detail-panel-edit-menu-trigger').click();
    await page.getByTestId('map-detail-panel-action-edit').click();
    const editor = page.getByTestId('meaning-editor-panel');
    await expect(editor).toHaveAttribute('data-meaning-editor-step', 'list');
    await editor.getByTestId('meaning-editor-relation-row').filter({ hasText: 'Checkout' }).click();
    await editor.getByTestId('meaning-editor-remove').click();
    await expect.poll(() => readDesktopFile(page, 'capabilities/refunds.md'), { timeout: 15_000 }).not.toContain('capabilities/checkout');
    await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).first().click();
    await expect.poll(() => readDesktopFile(page, 'capabilities/refunds.md'), { timeout: 15_000 }).toBe(before);

    await editor.getByTestId('meaning-editor-relation-row').first().focus();
    await page.keyboard.press('ControlOrMeta+k');
    const search = page.getByRole('dialog').getByRole('combobox');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await expect(editor).toHaveAttribute('data-meaning-editor-step', 'list');

    await editor.getByTestId('meaning-editor-add').click();
    await expect(editor.getByTestId('meaning-editor-target-matches')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveAttribute('data-meaning-editor-step', 'list');
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
  });

  await test.step('the delete question says what stays, and gives the keyboard back', async () => {
    await expect(panel).toBeVisible();
    await select(page, 'Refunds');
    await panel.getByTestId('map-detail-panel-edit-menu-trigger').click();
    await page.getByTestId('map-detail-panel-action-delete').click();
    await expect(page.getByTestId('map-detail-panel-delete-referrers')).toContainText('Pay API');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('map-detail-panel-delete-confirm')).toHaveCount(0);
    await expect.poll(() => activeTestId(page)).toBe('map-detail-panel-edit-menu-trigger');
    await page.keyboard.press('Enter');
    await page.getByTestId('map-detail-panel-action-delete').click();
    await page.getByTestId('map-detail-panel-delete-confirm-button').click();
    await expect.poll(() => readDesktopFile(page, 'capabilities/refunds.md'), { timeout: 15_000 }).toBeNull();
    const search = page.getByTestId('topology-index-search');
    await search.fill('refunds');
    await expect(page.getByTestId('topology-index-row').filter({ hasText: /refunds/i }).getByTestId('topology-index-name-only')).toBeVisible({ timeout: 15_000 });
    await search.fill('');
  });
});

test('Back never reopens a closed card or editor, and an open card stands when the person returns', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Refunds');
  await select(page, 'Checkout');
  const card = page.getByTestId('create-node-form');
  const editor = page.getByTestId('meaning-editor-panel');

  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-create-linked').click();
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-edit').click();
  await expect(editor).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editor).toHaveCount(0);

  await page.goBack();
  await expect(page.getByTestId('map-detail-panel')).toHaveAttribute('data-selected-node-title', 'Refunds', { timeout: 15_000 });
  await expect(card).toHaveCount(0);
  await expect(editor).toHaveCount(0);

  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-create-linked').click();
  await page.getByTestId('create-node-title').fill('Cart');
  const place = await page.getByTestId('create-node-parent').inputValue();
  expect(place, 'the card opens inside the chosen concept').not.toBe('');
  await page.getByTestId('app-nav-rail-item-changes').click();
  await expect(card).toHaveCount(0);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page.getByTestId('create-node-title')).toHaveValue('Cart', { timeout: 15_000 });
  await expect(page.getByTestId('create-node-parent')).toHaveValue(place);
});

test('the right-click menu stays whole in a small window at the largest text', async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem('atlas.appearance.text-size', 'larger'));
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Checkout');
  await page.setViewportSize({ width: 1040, height: 720 });
  await waitForMapStill(page);
  const at = await page.evaluate(() => {
    const node = window.__atlasMap!.nodes().find(({ id }) => id === 'capability:checkout')!;
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    return { x: canvas.x + node.x, y: canvas.y + node.y };
  });
  await page.mouse.click(at.x, at.y, { button: 'right' });
  const menu = page.getByTestId('map-context-menu');
  await waitForAnimationsDone(menu);
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.getByTestId('map-detail-panel-rename')).toBeFocused();
});

test('full detail shows a long concept\'s code and relations without a scroll, and Save stands in view', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Pay API');
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.getByTestId('map-detail-panel-open-full-detail').click();
  const detail = page.getByTestId('full-detail');
  await waitForAnimationsDone(detail);
  await expect(detail.locator('[data-fulldetail-code-location]')).toBeInViewport({ ratio: 1 });
  await expect(detail.locator('[data-fulldetail-group="depends-on"]')).toBeInViewport({ ratio: 1 });
  await expect(detail.locator('[data-fulldetail-reach-direct]')).toHaveText('Depends on 1 · Used by 0');

  await detail.getByTestId('node-explanation-edit-button').click();
  const save = detail.getByTestId('node-explanation-save');
  await expect(save).toBeDisabled();
  await page.keyboard.type(' Last.');
  await expect(save).toBeEnabled();
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect.poll(() => readDesktopFile(page, 'elements/pay-api.md'), { timeout: 15_000 }).toContain('halfway through. Last.');
  await expect.poll(() => activeTestId(page)).toBe('node-explanation-edit-button');
});

test('half-written words in full detail stay as the draft Documents keeps, and one press throws them away', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Pay API');
  const detail = page.getByTestId('full-detail');
  const open = async () => {
    await page.getByTestId('map-detail-panel-open-full-detail').click();
    await waitForAnimationsDone(detail);
  };
  await open();
  await detail.getByTestId('node-explanation-edit-button').click();
  await page.keyboard.type('Half a thought. ');
  // Escape closes the editor alone, and nothing asks.
  await page.keyboard.press('Escape');
  await expect(detail.getByTestId('node-explanation-waiting')).toBeVisible();
  await detail.getByTestId('node-explanation-edit-button').click();
  await page.keyboard.type('And more. ');
  await detail.getByTestId('full-detail-close').click();
  await expect(detail).toBeHidden();
  await expect(page.getByText('Your text is kept.')).toBeVisible();

  await open();
  await expect(detail.getByTestId('node-explanation-rendered')).toContainText('Half a thought.');
  await detail.getByTestId('node-explanation-discard').click();
  await expect(detail.getByTestId('node-explanation-waiting')).toBeHidden();
  await expect(detail.getByTestId('node-explanation-rendered')).not.toContainText('Half a thought.');
  expect(await readDesktopFile(page, 'elements/pay-api.md')).not.toContain('Half a thought.');
});

test('words over a document deleted outside are told at once that it is gone, and can be copied', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Pay API');
  await page.getByTestId('map-detail-panel-open-full-detail').click();
  const detail = page.getByTestId('full-detail');
  await waitForAnimationsDone(detail);
  await detail.getByTestId('node-explanation-edit-button').click();
  await page.keyboard.type('Half a thought. ');
  await expect(detail.getByTestId('node-explanation-save')).toBeEnabled();
  await removeDesktopFile(page, 'elements/pay-api.md');
  await expect(detail.getByTestId('node-explanation-gone')).toBeInViewport({ ratio: 1, timeout: 15_000 });
  await expect(detail.getByTestId('node-explanation-copy')).toBeInViewport({ ratio: 1 });
  await expect(detail.getByTestId('node-explanation-save')).toHaveCount(0);
  await expect(detail.getByTestId('node-explanation-input')).toHaveValue(/fails halfway through\.Half a thought\. $/);
});

test('the card\'s one paragraph opens with the caret after it, and says and copies like full detail once its document is gone', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void Object.assign(window, { __copied: text }) } });
  });
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Orders');
  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-describe').click();
  const words = page.getByTestId('map-detail-panel-describe');
  const before = await words.inputValue();
  await page.keyboard.type(' First words');
  // The window goes and comes back: the caret stays where the person left it.
  await words.evaluate((field) => { field.blur(); field.focus(); });
  await page.keyboard.type(' and later ones');
  await expect(words).toHaveValue(`${before} First words and later ones`);

  await removeDesktopFile(page, 'domains/orders.md');
  await expect(page.getByTestId('map-detail-panel-describe-gone')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('map-detail-panel-describe-save')).toHaveCount(0);
  await page.getByTestId('map-detail-panel-describe-copy').click();
  await expect(page.getByTestId('map-detail-panel-describe-copy')).toHaveText('Copied');
  expect(await page.evaluate(() => (window as unknown as { __copied?: string }).__copied)).toBe(`${before} First words and later ones`);
});

test('a change made outside says so and opens; the person\'s own save does not', async ({ page }) => {
  test.setTimeout(90_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Checkout');
  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-rename').click();
  await page.getByTestId('map-detail-panel-rename').fill('Checkout desk');
  await page.getByTestId('map-detail-panel-rename').press('Enter');
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Renamed' })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'outside' })).toHaveCount(0);

  await writeDesktopFile(page, 'domains/orders.md', SHOP['domains/orders.md'].replace('described here', 'changed outside'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const outside = page.locator('[data-sonner-toast]').filter({ hasText: 'outside' });
  await expect(outside).toHaveText(/changed outside.*Orders/i, { timeout: 30_000 });
  await outside.getByRole('button', { name: 'Open document' }).click();
  await expect(page).toHaveURL(/\/docs\/.*orders/);
});

test('Undo pressed right after Enter takes back the edit that Enter asked for', async ({ page }) => {
  test.setTimeout(120_000);
  await openFolder(page, SHOP);
  await expect(page.getByTestId('topology-index-tree')).toContainText('Orders', { timeout: 30_000 });
  await select(page, 'Refunds');
  const panel = page.getByTestId('map-detail-panel');
  const before = await readDesktopFile(page, 'capabilities/refunds.md');
  // Both keys in one task, so the write has not begun its first read when Undo is asked for.
  const enterThenUndo = () => page.evaluate(() => {
    const field = document.activeElement!;
    const press = (init: KeyboardEventInit) => (document.activeElement ?? field).dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    press({ key: 'Enter' });
    return Promise.resolve().then(() => press({ key: 'z', code: 'KeyZ', metaKey: true }));
  });
  const notice = (text: string) => page.locator('[data-sonner-toast]').filter({ hasText: text });

  await test.step('a rename', async () => {
    await panel.getByTestId('map-detail-panel-edit-menu-trigger').click();
    await page.getByTestId('map-detail-panel-action-rename').click();
    await page.getByTestId('map-detail-panel-rename').fill('Money back');
    await enterThenUndo();
    await expect(notice('Undid the change').first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => readDesktopFile(page, 'capabilities/refunds.md')).toBe(before);
    await expect(panel).toHaveAttribute('data-selected-node-title', 'Refunds');
  });

  await test.step('a delete, which comes back chosen', async () => {
    await panel.getByTestId('map-detail-panel-edit-menu-trigger').click();
    await page.getByTestId('map-detail-panel-action-delete').click();
    await page.getByTestId('map-detail-panel-delete-confirm-button').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => readDesktopFile(page, 'capabilities/refunds.md').catch(() => null), { timeout: 15_000 }).toBe(before);
    await expect(page.getByTestId('map-detail-panel')).toHaveAttribute('data-selected-node-title', 'Refunds', { timeout: 15_000 });
  });
});
