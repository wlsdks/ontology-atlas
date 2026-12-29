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

test('closing the example from another screen returns to the start screen and stores nothing', async ({ page }) => {
  const before = await openExampleAfterReading(page);
  await page.getByTestId('app-nav-rail-item-changes').click();
  await page.getByTestId('vault-switch-chip').click();
  await page.getByTestId('vault-switch-close-example').click();
  await expect(page.getByTestId('door-example')).toBeVisible();
  expect(await storedState(page)).toBe(before);
});

/** Leaving the app is leaving the example: the next launch finds the door and the same records. */
/** Settings › General, where Concept detail is chosen. */
async function openGeneralSettings(page: Page) {
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await page.getByTestId('app-settings-nav-screen').click();
}

async function expectNothingStored(page: Page, before: string) {
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-example')).toBeVisible();
  expect(await storedState(page)).toBe(before);
}

test('Back leaves the example for the start screen, from the map and from another screen', async ({ page }) => {
  await openExample(page, 'en');
  await page.goBack();
  await expect(page.getByTestId('door-example')).toBeVisible();
  await page.getByTestId('door-example-open').click();
  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('map-open-domains').click();
  await expect(page).toHaveURL(/\/en\/project/);
  await expect(page.getByTestId('app-nav-rail-item-map')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByTestId('ontology-map-canvas')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('door-example')).toBeVisible();
});

test('the door opens the example as a read-only map, named Example, in plain words, on the reading rail', async ({ page }) => {
  await openExample(page, 'en');

  await expect(page.getByTestId('vault-switch-chip')).toHaveText(/Example · Online store/);
  await expect(page.getByTestId('vault-switch-chip')).toHaveAttribute('data-example', 'true');
  const railItems = page.locator('[data-testid^="app-nav-rail-item-"]');
  await expect(railItems).toHaveCount(2);
  expect(await railItems.evaluateAll((items) => items.map((item) => item.getAttribute('data-testid')))).toEqual(
    ['map', 'changes'].map((id) => `app-nav-rail-item-${id}`),
  );
  await openGeneralSettings(page);
  await expect(page.getByTestId('app-settings-popover').getByRole('radio', { name: 'Plain words', exact: true })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');

  await page.getByTestId('vault-switch-chip').click();
  await expect(page.getByTestId('vault-switch-pick-other')).toHaveText('Open my folder');
});

test('a write in the example is refused with the reason and the way to a folder', async ({ page }) => {
  await openExample(page, 'en');

  await navigateInApp(page, '/en/?p=capabilities/refund&guides=off');
  await page.getByTestId('map-detail-panel-edit-menu-trigger').click();
  await page.getByTestId('map-detail-panel-action-edit').click();
  await expect(page.getByRole('dialog')).toContainText('Open ontology folder');

  await navigateInApp(page, '/en/changes/?view=unverified&guides=off');
  await expect(page.getByTestId('unknowns')).toHaveAttribute('data-unknowns-state', 'rows');
  await page.getByTestId('unknowns-list').getByText('Does a partial refund give back the points earned on the refunded items?').click();
  await expect(page.getByTestId('answer-field')).not.toBeEditable();
  await expect(page.getByTestId('unknowns-answer-form')).toContainText('The example is read only.');
  await expect(page.getByTestId('unknowns-settle')).toBeDisabled();

  await page.getByTestId('changes-tab-recheck').click();
  await expect(page.getByTestId('recheck-section')).toBeVisible();
  await expect(page.getByTestId('review-still-right')).toHaveCount(0);
  await expect(page.getByTestId('review-read-only')).toContainText('The example is read only');
  await expect(page.getByTestId('review-wrong')).toHaveCount(0);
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
  await openGeneralSettings(page);
  await page.getByTestId('app-settings-popover').getByRole('radio', { name: 'With code', exact: true }).click();
  await page.keyboard.press('Escape');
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
  await expect(page.getByTestId('review-asked')).toContainText('Refund Processing');
  await page.getByTestId('review-question').getByRole('link', { name: 'Open the document of Refund Processing' }).click();
  await expect(page.getByTestId('docs-example-label')).toHaveText('Example · read only');
  await expect(page.getByTestId('docs-example-label')).toHaveAttribute('title', /The example is read only\./);
  await expect(page.getByTestId('docs-example-open-mine')).toHaveText('Open my folder');
  await expect(page.getByTestId('docs-edit')).toHaveCount(0);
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
  await expect(page.locator('[data-testid^="app-nav-rail-item-"]')).toHaveCount(2);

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

/** The door's two actions, read as the eye meets them: Browse a bordered button, the example a link. */
async function doorActions(page: Page) {
  return page.evaluate(() => {
    const probe = (value: string) => {
      const span = document.createElement('span');
      span.style.color = value;
      document.body.append(span);
      const color = getComputedStyle(span).color;
      span.remove();
      return color;
    };
    const browse = document.querySelector<HTMLElement>('[data-door-action="browse"]')!;
    const example = document.querySelector<HTMLElement>('[data-door-action="example"]')!;
    const browseStyle = getComputedStyle(browse);
    const exampleStyle = getComputedStyle(example);
    const records = [...document.querySelectorAll<HTMLElement>('[data-testid="recent-vault-open"]')];
    const actions = document.querySelector<HTMLElement>('[data-testid="recent-vault-actions"], [data-testid="door-actions"]')!;
    const lastRecord = records.at(-1);
    return {
      browseBefore: Boolean(browse.compareDocumentPosition(example) & Node.DOCUMENT_POSITION_FOLLOWING),
      browse: {
        border: browseStyle.borderTopWidth,
        borderColor: browseStyle.borderTopColor === probe('var(--color-overlay-3)'),
        // The plane is an alpha tint, so compare it against the token resolved the same way.
        background: browseStyle.backgroundColor === (() => {
          const span = document.createElement('span');
          span.style.backgroundColor = 'var(--color-overlay-1)';
          document.body.append(span);
          const color = getComputedStyle(span).backgroundColor;
          span.remove();
          return color;
        })(),
      },
      example: {
        accent: exampleStyle.color === probe('var(--color-indigo-accent)'),
        background: exampleStyle.backgroundColor,
        border: exampleStyle.borderTopWidth,
        height: example.getBoundingClientRect().height,
      },
      recordBorders: records.map((record) => getComputedStyle(record).borderTopWidth),
      divider: {
        width: getComputedStyle(actions).borderTopWidth,
        belowLastRecord: lastRecord ? actions.getBoundingClientRect().top >= lastRecord.getBoundingClientRect().bottom : null,
      },
    };
  });
}

test('the door sets its two actions apart from the folder records, Browse before the example', async ({ page }) => {
  await seedKnownFolders(page);
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('recent-vault-open')).toHaveCount(KNOWN_FOLDERS.length);
  await expect(page.getByTestId('door-example-open')).toHaveText('Open the example map');
  await expect(page.getByTestId('door-example-open')).toHaveAccessibleDescription(
    'An online store · read only, so nothing is created on this computer',
  );

  const known = await doorActions(page);
  expect(known.browseBefore).toBe(true);
  expect(known.browse).toEqual({ border: '1px', borderColor: true, background: true });
  expect(known.example.accent).toBe(true);
  expect(known.example.background).toBe('rgba(0, 0, 0, 0)');
  expect(known.example.border).toBe('0px');
  expect(known.example.height).toBeGreaterThanOrEqual(24);
  // Records stay rows with no rest border; only the action is a box.
  for (const border of known.recordBorders) expect(border).toBe('0px');
  expect(known.divider).toEqual({ width: '1px', belowLastRecord: true });
});

test('a first run, with no records, keeps the same two actions in the same order past the same divider', async ({ page }) => {
  await page.goto('/en/?guides=off');
  await expect(page.getByTestId('door-recent-slot')).toBeVisible();
  const first = await doorActions(page);
  expect(first.browseBefore).toBe(true);
  expect(first.browse).toEqual({ border: '1px', borderColor: true, background: true });
  expect(first.example.accent).toBe(true);
  expect(first.divider.width).toBe('1px');
});
