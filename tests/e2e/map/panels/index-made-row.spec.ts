import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForMapStill } from "../../settle";

/**
 * A concept made from the list's + button is chosen for the person, so its row must be on screen.
 * Any other selection leaves the list where it stands (`index-no-growth.spec.ts`).
 */
const TREE = '[data-testid="topology-index-tree"]';

function folder(): Record<string, string> {
  const domains = Array.from({ length: 24 }, (_, i) => `domains/area-${String(i).padStart(2, "0")}`);
  const files: Record<string, string> = {
    "shop.md": `---\nuid: 11111111-1111-4111-8111-111111111111\nslug: shop\nkind: project\ntitle: Shop\ndomains: [${domains.join(", ")}]\n---\n`,
  };
  domains.forEach((slug, i) => {
    files[`${slug}.md`] = `---\nuid: 22222222-2222-4222-8222-${String(i).padStart(12, "0")}\nslug: ${slug}\nkind: domain\ntitle: Area ${i}\n---\n`;
  });
  return files;
}

/** Where the chosen row stands in the list, and how far the list is scrolled. */
const chosen = (page: Page) =>
  page.evaluate((selector) => {
    const tree = document.querySelector<HTMLElement>(selector)!;
    const row = tree.querySelector('[role="treeitem"][aria-selected="true"]');
    const [list, at] = [tree.getBoundingClientRect(), row?.getBoundingClientRect()];
    const fade = Number.parseFloat(getComputedStyle(tree).paddingBottom);
    return {
      title: row?.querySelector(".truncate")?.textContent?.trim() ?? null,
      inView: at !== undefined && at.top >= list.top - 1 && at.bottom <= list.bottom - fade + 1,
      scrollTop: tree.scrollTop,
      holdsFocus: tree.contains(document.activeElement),
    };
  }, TREE);

async function makeProject(page: Page, title: string, beforeEnter?: () => Promise<void>) {
  await page.getByTestId("topology-index-create").click();
  const form = page.getByTestId("create-node-form");
  await expect(form).toBeVisible();
  await page.getByTestId("create-node-kind-project").click();
  await expect(form).toHaveAttribute("data-create-kind", "project");
  await page.getByTestId("create-node-title").fill(title);
  await beforeEnter?.();
  await page.getByTestId("create-node-title").press("Enter");
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-title", title, { timeout: 15_000 });
  await expect.poll(async () => (await chosen(page)).title).toBe(title);
}

test("a project made from the list's + button has its row brought into view, but never under the pointer", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 700 });
  await installDesktopRailRuntime(page, folder(), undefined, { replaceFixture: true, writable: true });
  await page.goto("/en/?e2e=1&guides=off");
  await page.getByTestId("first-run-open").click();
  await expect(page.locator(TREE)).toContainText("Area 3", { timeout: 30_000 });
  const tree = (await page.locator(TREE).boundingBox())!;
  const overList = () => page.mouse.move(tree.x + tree.width / 2, tree.y + tree.height / 2);

  await test.step("its row comes into view and takes no focus", async () => {
    await makeProject(page, "Warehouse");
    await expect.poll(async () => (await chosen(page)).inView, { message: "the made project's row is out of view" }).toBe(true);
    expect((await chosen(page)).holdsFocus).toBe(false);
  });

  await test.step("a row already in view moves nothing", async () => {
    const before = (await chosen(page)).scrollTop;
    expect(before).toBeGreaterThan(0);
    await page.mouse.move(tree.x + tree.width + 200, tree.y + 200);
    expect((await chosen(page)).scrollTop).toBe(before);
  });

  await test.step("with the pointer over the list it waits until the pointer leaves", async () => {
    await page.locator(TREE).evaluate((list) => list.scrollTo({ top: 0 }));
    await makeProject(page, "Yard", overList);
    await waitForMapStill(page);
    expect((await chosen(page)).scrollTop, "the list moved under the pointer").toBe(0);
    await page.mouse.move(tree.x + tree.width + 200, tree.y + 200);
    await expect.poll(async () => (await chosen(page)).inView).toBe(true);
  });

  await test.step("the person's own scroll keeps the list where they put it", async () => {
    await page.locator(TREE).evaluate((list) => list.scrollTo({ top: 0 }));
    await makeProject(page, "Zone", overList);
    await page.mouse.wheel(0, 40);
    await expect.poll(async () => (await chosen(page)).scrollTop).toBe(40);
    await page.mouse.move(tree.x + tree.width + 200, tree.y + 200);
    await waitForMapStill(page);
    expect((await chosen(page)).scrollTop).toBe(40);
  });
});
