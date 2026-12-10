import { expect, test, type Page } from "@playwright/test";
import en from "../../../messages/en.json" with { type: 'json' };
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/*
 * The Projects destination means the selected project: the one whose page was opened last in this
 * session, else the folder's only project, else the list. Every step navigates in the app, since a
 * reload starts a new session and forgets the selection by design.
 */

const detail = en.projectPages.detail;
const selector = en.projectPages.selector;

function projectDoc(slug: string, title: string): string {
  return ["---", "kind: project", `slug: ${slug}`, `title: ${title}`, "---", "", `# ${title}`, "", `${title} exists for this spec.`, ""].join("\n");
}

const TWO_PROJECTS = {
  "projects/alpha-shop.md": projectDoc("alpha-shop", "Alpha Shop"),
  "projects/beta-ledger.md": projectDoc("beta-ledger", "Beta Ledger"),
};
const ONE_PROJECT = { "projects/alpha-shop.md": projectDoc("alpha-shop", "Alpha Shop") };

async function openFolder(page: Page, files: Record<string, string>) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, files, undefined, { replaceFixture: true });
  await mountDesktopVault(page);
  await expect(page.getByTestId("first-run-starter")).toHaveCount(0, { timeout: 20_000 });
}

const projectsDoor = (page: Page) => page.getByTestId("app-nav-rail-item-projects");

test.describe("the Projects destination opens the selected project", () => {
  test("with two projects it returns to the project opened last, and the list marks and leads with it", async ({ page }) => {
    await openFolder(page, TWO_PROJECTS);

    await projectsDoor(page).click();
    await expect(page).toHaveURL(/\/en\/projects\/$/);
    const grid = page.getByTestId("project-selector-grid");
    await expect(grid.getByTestId("project-selector-card")).toHaveCount(2);
    await expect(page.getByTestId("project-selector-selected-tag"), "nothing is selected before a project is opened").toHaveCount(0);
    await expect(grid.locator("> li"), "the grid holds only project cards").toHaveCount(2);
    await expect(grid.getByTestId("project-selector-next-slot")).toHaveCount(0);
    await expect(page.getByTestId("project-selector-next-slot")).toBeVisible();

    await grid.getByRole("link", { name: "Beta Ledger", exact: true }).click();
    await expect(page).toHaveURL(/\/project\/fallback\/\?slug=beta-ledger/);
    const switcher = page.getByTestId("project-detail-switch");
    await expect(switcher).toHaveText(detail.topBarSwitch);

    await page.getByTestId("app-nav-rail-item-map").click();
    await expect(page).toHaveURL(/\/en\/topology\//);
    await projectsDoor(page).click();
    await expect(page, "the destination returns to the project opened last").toHaveURL(/\/project\/fallback\/\?slug=beta-ledger/);

    await page.getByTestId("project-detail-switch").click();
    await expect(page).toHaveURL(/\/en\/projects\/$/);
    const first = grid.getByTestId("project-selector-card").first();
    await expect(first.getByRole("link", { name: "Beta Ledger", exact: true })).toHaveAttribute("aria-current", "true");
    await expect(first.getByTestId("project-selector-selected-tag")).toHaveText(selector.selectedTag);
    await expect(page.getByTestId("project-selector-selected-tag")).toHaveCount(1);
  });

  test("with one project its overview sends nowhere else and adds a project from its menu", async ({ page }) => {
    await openFolder(page, ONE_PROJECT);

    await projectsDoor(page).click();
    await expect(page).toHaveURL(/\/project\/fallback\/\?slug=alpha-shop/);
    await expect(page.getByTestId("project-detail-switch")).toHaveCount(0);

    await page.getByTestId("project-detail-more").click();
    const add = page.getByTestId("project-detail-new-project");
    await expect(add).toHaveText(detail.addProject);
    await expect(add).toHaveAttribute("href", /\/project\/new\//);
  });

  test("an address naming a project the folder does not hold lands on the folder's own project", async ({ page }) => {
    await openFolder(page, ONE_PROJECT);

    await page.goto("/en/project/fallback/?slug=another-folders-project&guides=off");
    await expect(page).toHaveURL(/\/project\/fallback\/\?slug=alpha-shop$/);
    await expect(page.getByRole("heading", { level: 1, name: "Alpha Shop" })).toBeVisible();
  });
});
