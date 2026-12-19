import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, seedKnownDesktopFolders, storefrontFiles } from '../desktop-rail-arrival-harness';
import { navigateInApp } from '../navigate-in-app';

/**
 * The door's example: the bundled online store, opened in memory and read only. It must leave the
 * person's computer as it found it, so the spec compares every stored value before and after.
 */

/** Two known folders: the launch stops at the door's chooser, which lists them above the example. */
const KNOWN_FOLDERS = ['/Users/probe/shop', '/Users/probe/claims'];
/** The known folder with a map in it, to switch to from the example. */
const SHOP = KNOWN_FOLDERS[0];

/** The door's own record of which picture it drew last, which moves on at every visit to the door. */
const DOOR_PICTURE_KEY = 'atlas.door.example';

/** Every localStorage entry and every IndexedDB record, as text, so two readings compare whole. */
async function storedState(page: Page): Promise<string> {
  return page.evaluate(async (doorPicture) => {
    const local = Object.keys(window.localStorage).filter((key) => key !== doorPicture).sort().map((key) => [key, window.localStorage.getItem(key)]);
    const databases = (await indexedDB.databases()).map((database) => database.name ?? '').sort();
    const records: unknown[] = [];
    for (const name of databases) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const store of [...db.objectStoreNames].sort()) {
        const all = await new Promise<unknown[]>((resolve, reject) => {
          const request = db.transaction(store, 'readonly').objectStore(store).getAll();
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        records.push([name, store, JSON.stringify(all)]);
      }
      db.close();
    }
    return JSON.stringify({ local, records });
  }, DOOR_PICTURE_KEY);
}

async function openExample(page: Page, locale: string) {
  await page.goto(`/${locale}/?guides=off`);
  await page.getByTestId('door-example-open').click();
  await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, {
    replaceFixture: true,
    folders: Object.fromEntries(KNOWN_FOLDERS.map((path) => [path, path === SHOP ? storefrontFiles() : {}])),
  });
});

async function seedKnownFolders(page: Page) {
  await seedKnownDesktopFolders(page, KNOWN_FOLDERS.map((path, index) => ({ path, hoursAgo: index + 1, counts: { documents: 3, concepts: 3 } })));
}

/** Opens the example from the door with the stored records read first; returns that reading. */
async function openExampleAfterReading(page: Page): Promise<string> {
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-example')).toBeVisible();
  const before = await storedState(page);
  await page.getByTestId('door-example-open').click();
  await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 30_000 });
  return before;
}

/** Leaving the app is leaving the example: the next launch finds the door and the same records. */
async function expectNothingStored(page: Page, before: string) {
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-example')).toBeVisible();
  expect(await storedState(page)).toBe(before);
}

test('the door opens the example as a read-only map, named Example, in General, on the reading rail', async ({ page }) => {
  await openExample(page, 'en');

  await expect(page.getByTestId('vault-switch-chip')).toHaveText(/Example · Online store/);
  await expect(page.getByTestId('vault-switch-chip')).toHaveAttribute('data-example', 'true');
  const railItems = page.locator('[data-testid^="app-nav-rail-item-"]');
  await expect(railItems).toHaveCount(3);
  expect(await railItems.evaluateAll((items) => items.map((item) => item.getAttribute('data-testid')))).toEqual(
    ['map', 'projects', 'changes'].map((id) => `app-nav-rail-item-${id}`),
  );
  await page.getByTestId('topology-view-3d').click();
  await expect(page.getByTestId('topology-view-menu-words-general')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  await page.getByTestId('vault-switch-chip').click();
  await expect(page.getByTestId('vault-switch-pick-other')).toHaveText('Open my folder');
});

test('a write in the example is refused with the reason and the way to a folder', async ({ page }) => {
  await openExample(page, 'en');

  await navigateInApp(page, '/en/?p=capabilities/refund&guides=off');
  await page.getByTestId('map-detail-panel-action-edit').first().click();
  await expect(page.getByRole('dialog')).toContainText('Open ontology folder');

  await navigateInApp(page, '/en/changes/?view=unverified&guides=off');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');
  await page.getByTestId('unknowns-list').getByText('Does a partial refund give back the points earned on the refunded items?').click();
  await expect(page.getByTestId('unknowns-answer')).toBeDisabled();
  await expect(page.getByTestId('unknowns-answer-form')).toContainText('The example is read only.');
  await expect(page.getByTestId('unknowns-settle')).toBeDisabled();

  await page.getByTestId('changes-tab-recheck').click();
  await expect(page.getByTestId('recheck-section')).toBeVisible();
  await expect(page.getByTestId('recheck-pane-still-true')).toHaveCount(0);
  await page.getByTestId('changes-tab-merged').click();
  await expect(page.getByTestId('change-example-no-history')).toHaveText(/The example has no Git history/);
});

test('opening and leaving the example changes nothing stored on the computer', async ({ page }) => {
  await seedKnownFolders(page);
  const before = await openExampleAfterReading(page);
  // A reading session: a concept and its walk, the view mode switched, then the other screens.
  await navigateInApp(page, '/en/?p=capabilities/refund&guides=off');
  await expect(page.getByTestId('map-detail-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('topology-view-menu-words-developer').click();
  await navigateInApp(page, '/en/changes/?guides=off');
  await page.getByTestId('changes-tab-merged').click();
  await expect(page.getByTestId('change-example-no-history')).toBeVisible();
  await page.getByTestId('changes-tab-unverified').click();
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');

  await expectNothingStored(page, before);
});

test('a document opened from Changes reads as the example and keeps no edit, tab or recent', async ({ page }) => {
  await seedKnownFolders(page);
  const before = await openExampleAfterReading(page);

  await navigateInApp(page, '/en/changes/?guides=off');
  await page.getByTestId('recheck-row').filter({ hasText: 'Account Closure' }).click();
  await page.getByTestId('recheck-pane').getByRole('link', { name: 'Open the document of Account Closure' }).click();
  await expect(page.getByTestId('docs-example-label')).toHaveText('Example · read only');
  await expect(page.getByTestId('docs-example-read-only')).toContainText('The example is read only.');
  await expect(page.getByTestId('docs-example-open-mine')).toHaveText('Open my folder');
  await expect(page.getByTestId('docs-local-synced')).toHaveCount(0);
  await expect(page.getByTestId('docs-editor-mode')).toHaveCount(0);
  await expect(page.getByTestId('docs-file-rename')).toHaveCount(0);
  await expect(page.getByTestId('doc-review-action')).toHaveCount(0);
  // An edit attempted from the keyboard: the shortcut, typed words and a save.
  await page.getByTestId('docs-reading-pane').click();
  await page.keyboard.press('e');
  await page.keyboard.type(' changed');
  await page.keyboard.press('Meta+s');
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(0);

  await expectNothingStored(page, before);
});

test('the example on the hex board lays it out afresh and remembers no placement', async ({ page }) => {
  await seedKnownFolders(page);
  await page.addInitScript(() => window.localStorage.setItem('atlas.appearance.hex-board', 'on'));
  const before = await openExampleAfterReading(page);

  // The board has laid out its capabilities, the moment a folder's placement is written.
  await expect(page.getByTestId('hex-board-map')).not.toHaveAttribute('data-hex-capabilities', '0');
  expect(await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith('atlas.map.hex-board.v1')))).toEqual([]);

  await expectNothingStored(page, before);
});

test('a known folder opened from the example takes the chip and the whole rail', async ({ page }) => {
  await seedKnownFolders(page);
  await openExample(page, 'en');
  await expect(page.locator('[data-testid^="app-nav-rail-item-"]')).toHaveCount(3);

  await page.getByTestId('vault-switch-chip').click();
  await page.getByTestId('vault-switch-popover').getByRole('button', { name: /shop/ }).first().click();

  await expect(page.getByTestId('vault-switch-chip')).toHaveText(/shop/, { timeout: 30_000 });
  await expect(page.getByTestId('vault-switch-chip')).not.toHaveAttribute('data-example', 'true');
  await expect.poll(() => page.locator('[data-testid^="app-nav-rail-item-"]').count()).toBeGreaterThan(3);
});

test('in Korean the example reads the Korean overlay', async ({ page }) => {
  await openExample(page, 'ko');

  // The retired address opens Review's Unverified tab.
  await navigateInApp(page, '/ko/unknowns/?guides=off');
  await expect(page).toHaveURL(/\/ko\/changes\/\?(?:.*&)?view=unverified/);
  await expect(page.getByTestId('changes-tab-unverified')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');
  await expect(page.getByTestId('unknowns-list')).toContainText('결제가 끝나지 않으면 예약한 재고를 얼마 동안 잡아 두는지.');
  await navigateInApp(page, '/ko/?p=domains/inventory&guides=off');
  await expect(page.getByTestId('map-detail-panel')).toContainText(/[가-힣]{4,}/);
});
