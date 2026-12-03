import { expect, type Page } from "@playwright/test";

/**
 * Opens the Wiki place the way a person does: from Sources by the index's Wiki row, or by the
 * header's Wiki place while the index is folded; already on the Wiki, it presses nothing.
 */
export async function openWikiPlace(page: Page): Promise<void> {
  const wikiIndex = page.getByTestId("library-wiki");
  const sourcesBack = page.getByTestId("library-sources-back");
  const headerWiki = page.getByTestId("library-place-wiki");
  await expect(wikiIndex.or(sourcesBack).or(headerWiki).first()).toBeVisible({ timeout: 30_000 });
  if (await sourcesBack.isVisible()) await sourcesBack.click();
  else if (await headerWiki.isVisible() && (await headerWiki.getAttribute("aria-checked")) !== "true") await headerWiki.click();
  await expect(wikiIndex.or(headerWiki.and(page.locator('[aria-checked="true"]'))).first()).toBeVisible();
}
