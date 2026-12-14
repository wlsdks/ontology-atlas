import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, seedKnownDesktopFolders } from '../desktop-rail-arrival-harness';
import { navigateInApp } from '../navigate-in-app';

/**
 * The door's example: the bundled online store, opened in memory and read only. It must leave the
 * person's computer as it found it, so the spec compares every stored value before and after.
 */

/** Two known folders: the launch stops at the door's chooser, which lists them above the example. */
const KNOWN_FOLDERS = ['/Users/probe/shop', '/Users/probe/claims'];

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
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, folders: Object.fromEntries(KNOWN_FOLDERS.map((path) => [path, {}])) });
});

test('the door opens the example as a read-only map, named Example, in General, on the reading rail', async ({ page }) => {
  await openExample(page, 'en');

  await expect(page.getByTestId('vault-switch-chip')).toHaveText(/Example · Online store/);
  await expect(page.getByTestId('vault-switch-chip')).toHaveAttribute('data-example', 'true');
  const railItems = page.locator('[data-testid^="app-nav-rail-item-"]');
  await expect(railItems).toHaveCount(4);
  expect(await railItems.evaluateAll((items) => items.map((item) => item.getAttribute('data-testid')))).toEqual(
    ['map', 'changes', 'unknowns', 'projects'].map((id) => `app-nav-rail-item-${id}`),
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

  await navigateInApp(page, '/en/unknowns/?guides=off');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');
  await page.getByTestId('unknowns-list').getByText('Does a partial refund give back the points earned on the refunded items?').click();
  await expect(page.getByTestId('unknowns-answer')).toBeDisabled();
  await expect(page.getByTestId('unknowns-answer-form')).toContainText('The example is read only.');
  await expect(page.getByTestId('unknowns-settle')).toBeDisabled();

  await navigateInApp(page, '/en/changes/?guides=off');
  await expect(page.getByTestId('change-example-no-history')).toHaveText(/The example has no Git history/);
  await expect(page.getByTestId('recheck-section')).toBeVisible();
});

test('opening and leaving the example changes nothing stored on the computer', async ({ page }) => {
  await seedKnownDesktopFolders(page, KNOWN_FOLDERS.map((path, index) => ({ path, hoursAgo: index + 1, counts: { documents: 3, concepts: 3 } })));
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-example')).toBeVisible();
  const before = await storedState(page);

  await page.getByTestId('door-example-open').click();
  await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 30_000 });
  // A reading session: a concept and its walk, the view mode switched, then the other screens.
  await navigateInApp(page, '/en/?p=capabilities/refund&guides=off');
  await expect(page.getByTestId('map-detail-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('topology-view-menu-words-developer').click();
  await navigateInApp(page, '/en/changes/?guides=off');
  await expect(page.getByTestId('change-example-no-history')).toBeVisible();
  await navigateInApp(page, '/en/unknowns/?guides=off');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');

  // Leaving the app is leaving the example: the next launch finds the door and the same records.
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-example')).toBeVisible();
  expect(await storedState(page)).toBe(before);
});

test('in Korean the example reads the Korean overlay', async ({ page }) => {
  await openExample(page, 'ko');

  await navigateInApp(page, '/ko/unknowns/?guides=off');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');
  await expect(page.getByTestId('unknowns-list')).toContainText('결제가 끝나지 않으면 예약한 재고를 얼마 동안 잡아 두는지.');
  await navigateInApp(page, '/ko/?p=domains/inventory&guides=off');
  await expect(page.getByTestId('map-detail-panel')).toContainText(/[가-힣]{4,}/);
});
