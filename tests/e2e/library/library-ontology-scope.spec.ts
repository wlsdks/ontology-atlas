import { expect, test, type Page } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault } from '../desktop-rail-arrival-harness';
import { MIXED_LIBRARY_VAULT } from '../fixtures/library-ontology-scope';

/*
 * Which documents the map's Documents view holds (the five schema kinds, never a path or `describes:`) is
 * proven in `src-tauri/crates/folder-views/src/documents/collections.rs`; these walks keep the reader
 * switch, tabs and pins across scopes, and the return to the map.
 */

async function loadVault(page: Page, seed: Record<string, string>) {
  await installDesktopRailRuntime(page, seed, undefined, { replaceFixture: true });
  await mountDesktopVault(page);
  await expect(page.getByTestId('first-run-starter')).toHaveCount(0);
}

async function openOntology(page: Page, slug: string) {
  const query = new URLSearchParams({ guides: 'off', slug });
  await page.goto(`/en/docs/?${query}`);
  await expectReader(page, 'ontology', 'Settlement');
}

/** The page's one heading is the open document; only the reader outside the ontology offers the way back to it. */
async function expectReader(page: Page, scope: 'ontology' | 'outside', title: string) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.getByTestId('docs-compatibility-library-return')).toBeVisible({ visible: scope === 'outside' });
}

async function pinCurrentDocument(page: Page) {
  await page.getByRole('button', { name: 'Open palette (search · commands · tags)' }).click();
  const palette = page.getByRole('dialog', { name: 'Ontology documents palette' });
  const search = palette.getByRole('combobox', {
    name: 'Search, command or tag in Ontology documents',
  });
  await search.fill('> Pin this doc');
  await expect(palette.getByRole('option', { name: /Pin this doc/ })).toHaveCount(1);
  await search.press('Enter');
  await expect(palette).toHaveCount(0);
}

test('a wiki page opens in the wiki, and any other document outside the ontology in the Document reader', async ({ page }) => {
  await loadVault(page, MIXED_LIBRARY_VAULT);
  await openOntology(page, 'capabilities/settlement');
  await expect(page.locator('[data-docs-viewer]')).toContainText('Schedules funds after capture');
  await expect(page.getByRole('link', { name: 'Vault instructions', exact: true })).toHaveAttribute(
    'href',
    /\/docs\/.+slug=README/,
  );
  await expect(
    page.getByRole('link', { name: 'Plain note in ontology folder', exact: true }),
  ).toHaveAttribute('href', /\/docs\/.+slug=docs%2Fontology%2Fplain-note/);

  await page.getByRole('link', { name: 'Ordinary wiki note', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/library\/.+page=wiki(%2F|\/)settlement-note/);
  await page.goBack();
  await expectReader(page, 'ontology', 'Settlement');

  await page.getByRole('link', { name: 'Plain note in ontology folder', exact: true }).click();
  await expect(page).toHaveURL(/\/en\/docs\/.+slug=docs%2Fontology%2Fplain-note/);
  await expectReader(page, 'outside', 'Plain note in ontology folder');
  await expect(page.getByTestId('docs-sidebar-new-doc')).toHaveCount(0);
  await expect(page.locator('[data-docs-header-zone="tabs"]')).not.toContainText('Settlement');

  await page.getByTestId('docs-compatibility-library-return').click();
  await expect(page).toHaveURL((url) =>
    url.pathname === '/en/docs/' &&
    !url.searchParams.has('tab') &&
    url.searchParams.get('slug') === 'capabilities/settlement'
  );
  await expect(page.locator('[data-docs-viewer]')).toContainText('Schedules funds after capture');
  expect(new URL(page.url()).searchParams.get('slug')).toBe('capabilities/settlement');
  expect(new URL(page.url()).hash).toBe('');
  await expectReader(page, 'ontology', 'Settlement');
  await expect(page.locator('[data-docs-header-zone="tabs"]')).toContainText('Settlement');
  await expect(page.locator('[data-docs-header-zone="tabs"]')).not.toContainText('Plain note in ontology folder');

  await page.goto('/en/library/?tab=ontology&slug=README&source=local#details');
  await expect(page).toHaveURL(/\/en\/docs\/.+slug=README/);
  expect(new URL(page.url()).hash).toBe('#details');
  await expectReader(page, 'outside', 'Vault instructions');
});

test('pinned, recent, and restored tabs stay inside the ontology scope', async ({ page }) => {
  await loadVault(page, MIXED_LIBRARY_VAULT);
  await openOntology(page, 'capabilities/settlement');

  await page.getByRole('button', { name: /domains/ }).first().click();
  await page
    .getByTestId('docs-vault-doc-list')
    .getByRole('button', { name: 'Payments', exact: true })
    .click();
  await page.locator('#main').getByRole('button', { name: 'Settlement', exact: true }).click();
  await pinCurrentDocument(page);

  await page.getByRole('link', { name: 'Vault instructions', exact: true }).click();
  await expectReader(page, 'outside', 'Vault instructions');
  await pinCurrentDocument(page);
  await page.getByTestId('docs-compatibility-library-return').click();

  await expect(page.getByText('Pinned · 1')).toBeVisible();
  // Recent lists the way back to the others: the open document is the tab, not a Recent row.
  await expect(page.getByText('Recent · 1')).toBeVisible();
  await expect(page.getByTestId('docs-vault-doc-list').getByText('Vault instructions')).toHaveCount(0);
  await expect(page.locator('[data-docs-header-zone="tabs"]')).toContainText('Settlement');
  await expect(page.locator('[data-docs-header-zone="tabs"]')).toContainText('Payments');
  await expect(page.locator('[data-docs-header-zone="tabs"]')).not.toContainText('Vault instructions');
});

test('returning from the Documents view keeps the selected map concept and search', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await loadVault(page, MIXED_LIBRARY_VAULT);
  const search = page.getByTestId('topology-index-search');
  await search.fill('Settlement');
  await page.locator('[data-index-row="capability:settlement"]').click();
  // The Documents door is the last row of the map's View menu.
  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('map-open-documents').click();
  await expect(page.getByTestId('docs-editor-path')).toHaveText('capabilities/settlement.md');
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page).toHaveURL(/p=capability%3Asettlement/);
  await expect(search).toHaveValue('Settlement');
  await expect(page.locator('[data-index-row="capability:settlement"]')).toHaveAttribute('aria-selected', 'true');

  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('map-open-documents').click();
  await page.getByTestId('docs-editor-path').click();
  await page.keyboard.press('g');
  await page.keyboard.press('m');
  await expect(page).toHaveURL(/p=capability%3Asettlement/);
  await expect(search).toHaveValue('Settlement');

  await page.getByTestId('topology-view-3d').click();
  await page.getByTestId('map-open-documents').click();
  await expect(page.getByTestId('docs-editor-path')).toHaveText('capabilities/settlement.md');
});
