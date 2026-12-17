import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { navigateInApp } from "../../navigate-in-app";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

const TREE = '[data-testid="topology-index-tree"]';
const LOOSE_CONCEPTS = 120;

function folderWithLooseConcepts(): Record<string, string> {
  const files: Record<string, string> = {
    "shop.md": "---\nuid: 11111111-1111-4111-8111-111111111111\nslug: shop\nkind: project\ntitle: Shop\n---\n",
  };
  for (let i = 0; i < LOOSE_CONCEPTS; i += 1) {
    const uid = `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`;
    files[`elements/loose-${i}.md`] = `---\nuid: ${uid}\nslug: elements/loose-${i}\nkind: element\ntitle: Loose ${i}\n---\n`;
  }
  return files;
}

const topLevel = (page: Page) =>
  page.evaluate((tree) => {
    const rows = [...document.querySelectorAll<HTMLElement>(`${tree} [role="treeitem"][aria-level="1"]`)];
    return { rendered: rows.length, total: Number(rows[0]?.getAttribute("aria-setsize") ?? 0) };
  }, TREE);

const focusedRow = (page: Page) =>
  page.evaluate(() => {
    const row = document.activeElement as HTMLElement | null;
    return {
      level: row?.getAttribute("aria-level"),
      position: Number(row?.getAttribute("aria-posinset")),
      id: row?.dataset.indexRow ?? null,
    };
  });

test("the INDEX renders the rows in view and still reaches every row", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, folderWithLooseConcepts(), undefined, { replaceFixture: true });
  await page.goto("/en/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await expect.poll(async () => (await topLevel(page)).total).toBeGreaterThan(LOOSE_CONCEPTS);

  const first = await topLevel(page);
  expect(first.rendered, "every top-level row is in the DOM").toBeLessThan(first.total);

  await page.locator(`${TREE} [role="treeitem"]`).first().focus();
  await page.keyboard.press("End");
  await expect.poll(async () => (await focusedRow(page)).position).toBe(first.total);
  const last = await focusedRow(page);
  expect(last.level).toBe("1");

  await page.keyboard.press("Home");
  await expect.poll(async () => (await focusedRow(page)).position).toBe(1);

  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  await page.keyboard.press("PageDown");
  await expect.poll(async () => (await focusedRow(page)).position, { message: "PageDown let focus fall out of the tree" }).toBe(31);
  await page.keyboard.press("PageUp");
  await expect.poll(async () => (await focusedRow(page)).position, { message: "PageUp let focus fall out of the tree" }).toBe(21);
  await expect(page.locator(`${TREE} [role="treeitem"][aria-posinset="21"]`)).toBeFocused();

  await page.locator(TREE).evaluate((tree) => tree.scrollTo({ top: tree.scrollHeight }));
  await expect
    .poll(() => page.locator(`${TREE} [role="treeitem"][tabindex="0"]`).count(), { message: "a scrolled tree lost its tab stop" })
    .toBe(1);

  await page.locator(TREE).evaluate((tree) => tree.scrollTo({ top: 0 }));
  await navigateInApp(page, `/en/topology/?e2e=1&guides=off&p=${encodeURIComponent(last.id!)}`);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", last.id!);
  expect(await page.locator(TREE).evaluate((tree) => tree.scrollTop), "a selection scrolled the tree").toBe(0);

  // The keyboard still reaches the selected row in the window's far end.
  await page.locator(`${TREE} [role="treeitem"]`).first().focus();
  await page.keyboard.press("End");
  await expect(page.locator(`${TREE} [data-index-row="${last.id}"]`)).toBeFocused();
  await expect(page.locator(`${TREE} [data-index-row="${last.id}"]`)).toHaveAttribute("aria-selected", "true");
});
