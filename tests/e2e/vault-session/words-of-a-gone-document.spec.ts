import { expect, test, type Page } from '@playwright/test';

import { installDesktopRailRuntime, readDesktopFile, removeDesktopFile } from '../desktop-rail-arrival-harness';
import { visitInApp } from '../navigate-in-app';

const concept = (slug: string, kind: string, title: string, uid: string, extra: string[] = []) =>
  ['---', `uid: 11111111-1111-4111-8111-${uid}`, `kind: ${kind}`, `slug: ${slug}`, `title: ${title}`, ...extra, '---', '', `${title} is described here.`, ''].join('\n');

const FILES = {
  'shop.md': concept('shop', 'project', 'Shop', '000000000001', ['domains: [domains/support, domains/orders]']),
  'domains/support.md': concept('domains/support', 'domain', 'Support desk', '000000000002'),
  'domains/orders.md': concept('domains/orders', 'domain', 'Orders', '000000000003'),
  'wiki/refunds.md': '# Refund rules\n\nRefunds take five days.\n',
  'wiki/returns.md': '# Return rules\n\nReturns are free.\n',
};
const DOCUMENT = { home: '/en/docs/', address: '/en/docs/?slug=domains/support', file: 'domains/support.md', title: 'Support desk', other: 'Orders' };
const PAGE = { home: '/en/library/?tab=wiki', address: '/en/library/?tab=wiki&page=wiki/refunds', file: 'wiki/refunds.md', title: 'Refund rules', other: 'Return rules' };

async function openFolder(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, FILES, undefined, { replaceFixture: true, writable: true });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => void Object.assign(window, { __copied: text }) } });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/en/?guides=off&e2e=1');
  await page.getByTestId('first-run-open').click();
  await expect(page.getByTestId('topology-index-row').filter({ hasText: 'Support desk' }).first()).toBeVisible({ timeout: 30_000 });
}

/** A press on the menu: a push made from the page itself is not one the router can hold back. */
const leaveByMenu = (page: Page) => page.getByRole('link', { name: 'Harness', exact: true }).click();
const arrivedElsewhere = (page: Page) => expect(page.getByRole('heading', { name: 'Harness', level: 1 })).toBeVisible();

const editorOf = (page: Page) => page.getByRole('textbox', { name: 'Markdown editor' });

async function writeIn(page: Page, address: string, words: string) {
  await visitInApp(page, address);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = editorOf(page);
  await editor.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(field.value.length, field.value.length));
  await editor.pressSequentially(words);
}

for (const [where, { home, address, file, title }] of [['Documents', DOCUMENT], ['the Wiki', PAGE]] as const) {
  test(`${where}: words left in a document whose file is deleted open again by its address and by its list`, async ({ page }) => {
    await openFolder(page);
    await writeIn(page, address, 'Never saved.');
    await leaveByMenu(page);
    await arrivedElsewhere(page);
    await removeDesktopFile(page, file);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await page.goBack();
    await expect(page.getByTestId('editor-gone')).toBeVisible({ timeout: 15_000 });
    await expect(editorOf(page)).toHaveValue(/Never saved\.$/);
    await expect(page.getByTestId('docs-missing-slug-banner')).toHaveCount(0);

    await leaveByMenu(page);
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(editorOf(page)).toHaveValue(/Never saved\.$/);

    // The app ends and starts again with the words still waiting.
    await page.goto(`${home}${home.includes('?') ? '&' : '?'}guides=off&e2e=1`);
    const row = page.getByTestId('docs-stranded-row');
    await expect(row).toHaveText(`Unsaved writing: ${title}`, { timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Go on writing' })).toBeVisible();
    await row.click();
    await expect(editorOf(page)).toHaveValue(/Never saved\.$/);
    // The notice led here: the words are on screen, so nothing says that they wait.
    await expect(page.getByRole('button', { name: 'Go on writing' })).toHaveCount(0);
    if (where === 'Documents') await expect(page.locator('.docs-vault-tab-strip [aria-current="page"]')).toHaveText(title);
    await page.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __copied?: string }).__copied)).toMatch(/Never saved\.$/);
    // One place saves, and it offers what can be done now; the shortcut does the same.
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Save as a new document' })).toHaveCount(1);
    await editorOf(page).press('Meta+s');
    await expect.poll(() => readDesktopFile(page, file)).toMatch(/Never saved\.\n?$/);
    await expect(row).toHaveCount(0);
    await expect(page.getByTestId('editor-gone')).toHaveCount(0);
    await expect(editorOf(page)).toHaveValue(/Never saved\./);
  });

  test(`${where}: leaving a document that is gone asks about its words, and discarding them leaves none behind`, async ({ page }) => {
    await openFolder(page);
    await writeIn(page, address, 'Never saved.');
    await removeDesktopFile(page, file);
    await expect(page.getByTestId('editor-gone')).toBeVisible({ timeout: 15_000 });
    await leaveByMenu(page);
    await page.getByRole('button', { name: 'Discard and leave' }).click();
    await arrivedElsewhere(page);
    await visitInApp(page, home);
    await expect(page.getByTestId('docs-stranded')).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('editor-draft:')))).toEqual([]);
  });
}

test('another page of the Wiki is not opened over the words of a gone one before the person answers', async ({ page }) => {
  await openFolder(page);
  await writeIn(page, PAGE.address, 'Never saved.');
  await removeDesktopFile(page, PAGE.file);
  await expect(page.getByTestId('editor-gone')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('library-index').getByText(PAGE.other).first().click();
  await expect(page.getByTestId('leave-question')).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(editorOf(page)).toHaveValue(/Never saved\.$/);
  await page.getByTestId('library-index').getByText(PAGE.other).first().click();
  await page.getByRole('button', { name: 'Discard and leave' }).click();
  await expect(page).toHaveURL(/returns/);
  await expect(page.getByTestId('docs-stranded')).toHaveCount(0);
});

test('a document deleted here goes at once, and its unsaved words wait in the list', async ({ page }) => {
  await openFolder(page);
  await writeIn(page, DOCUMENT.address, 'Never saved.');
  await leaveByMenu(page);
  await arrivedElsewhere(page);
  await page.goto('/en/docs/?slug=domains/support&guides=off&e2e=1');
  await page.getByTestId('docs-file-delete').click({ timeout: 30_000 });
  await page.getByTestId('docs-delete-dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByTestId('docs-delete-dialog')).toHaveCount(0);
  await expect(page.getByTestId('leave-question')).toHaveCount(0);
  await expect(page.getByTestId('editor-gone')).toHaveCount(0);
  await page.getByTestId('docs-stranded-row').click();
  await expect(editorOf(page)).toHaveValue(/Never saved\.$/);
});
