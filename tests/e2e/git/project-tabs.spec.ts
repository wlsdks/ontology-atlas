import { expect, test, type Page } from "@playwright/test";

import { chooseDesktopFolder, holdDesktopReads, NATIVE_LATENCY_MS, releaseDesktopReads, seedKnownDesktopFolders, storefrontFiles } from "../desktop-rail-arrival-harness";
import { goToPlace, installGitBridge } from "./git-bridge";

/**
 * Several projects as tabs in the title bar of Git. One press changes the open folder of the whole app; the
 * row stays where it is while the folder opens, and it is the same row after a restart.
 */

const HOME = "/Users/probe/dev";
const [SHOP, GAME, HAND] = ["shop", "game", "quiet-hand"].map((name) => `${HOME}/${name}`) as [string, string, string];
const THREE = [SHOP, GAME, HAND];

const tabs = (page: Page) => page.getByRole("tab").and(page.getByTestId("project-tab"));
const tab = (page: Page, folder: string) => page.locator(`[data-testid="project-tab"][data-project="${folder}"]`);
const names = (page: Page) => tabs(page).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label")));
const openName = async (page: Page) => page.locator('[data-testid="project-tab"][aria-selected="true"]:not([aria-busy])').getAttribute("aria-label");

/** Opens Git on the first of `folders`, which Atlas opened last; the others are known, and so are `gone`, which are not on the disk; `unknown` are there, and Atlas never met them. */
async function openGitOn(page: Page, folders: readonly string[], { withTabs = [], gone = [], unknown = [], latency }: { withTabs?: readonly string[]; gone?: readonly string[]; unknown?: readonly string[]; latency?: number } = {}): Promise<void> {
  await installGitBridge(page, { fetchedMinutesAgo: 12 }, {
    replaceFixture: true,
    folders: Object.fromEntries([...folders, ...unknown].map((folder) => [folder, storefrontFiles()])),
    latency,
  });
  await seedKnownDesktopFolders(page, [...folders, ...gone].map((path, hoursAgo) => ({ path, hoursAgo })));
  await page.addInitScript((keys: readonly string[]) => {
    localStorage.setItem("ontology-atlas:launch-folder:v1", "last");
    if (keys.length > 0 && localStorage.getItem("ontology-atlas:git-project-tabs:v1") === null) localStorage.setItem("ontology-atlas:git-project-tabs:v1", JSON.stringify(keys));
  }, withTabs);
  await page.goto("/en/git/?guides=off");
  await page.getByTestId("git-bar").waitFor({ timeout: 20_000 });
}

/** The folder is open and its page stands. */
async function arrivedIn(page: Page, name: string): Promise<void> {
  await expect.poll(() => openName(page)).toBe(name);
  await expect(page.getByTestId("git-bar")).toBeVisible();
}

test("a person adds, opens, orders and closes projects, and finds them again after a restart", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE);
  // One project is a tab that cannot be closed, and the press that adds another says so.
  await arrivedIn(page, "shop");
  await expect(tabs(page)).toHaveCount(1);
  await expect(tab(page, SHOP).locator("[data-tab-close]")).toHaveCount(0);
  await tab(page, SHOP).press("Delete");
  await tab(page, SHOP).click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(1);
  await expect(page.getByTestId("project-tab-add")).toHaveText("Add project");

  await page.getByTestId("project-tab-add").click();
  const menu = page.getByTestId("project-tab-add-menu");
  await expect(menu.getByRole("menuitem")).toHaveText([/^game/, /^quiet-hand/, "Choose another folder…"]);
  await menu.getByRole("menuitem").first().click();
  await arrivedIn(page, "game");
  expect(await names(page)).toEqual(["shop", "game"]);
  await expect(page.getByTestId("project-tab-add")).toHaveText("");
  await page.getByTestId("project-tab-add").click();
  await page.keyboard.press("Enter");
  await arrivedIn(page, "quiet-hand");
  expect(await names(page)).toEqual(["shop", "game", "quiet-hand"]);

  // The whole app follows, and Git finds the same row.
  await tab(page, GAME).click();
  await arrivedIn(page, "game");
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("vault-switch-chip")).toContainText("game");
  await expect(tabs(page)).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await arrivedIn(page, "game");
  expect(await names(page)).toEqual(["shop", "game", "quiet-hand"]);

  // The keyboard walks without opening, and moves the tab it is on.
  await tab(page, GAME).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, HAND)).toBeFocused();
  expect(await openName(page)).toBe("game");
  await page.keyboard.press("Alt+ArrowLeft");
  await page.keyboard.press("Alt+ArrowLeft");
  expect(await names(page)).toEqual(["quiet-hand", "shop", "game"]);
  await expect(tab(page, HAND)).toBeFocused();

  await page.reload();
  await arrivedIn(page, "game");
  expect(await names(page)).toEqual(["quiet-hand", "shop", "game"]);

  // Closing the open one opens its neighbour, and takes no folder away.
  await tab(page, GAME).focus();
  await page.keyboard.press("Delete");
  await arrivedIn(page, "shop");
  expect(await names(page)).toEqual(["quiet-hand", "shop"]);
  await expect(tab(page, SHOP)).toBeFocused();
  await tab(page, HAND).hover();
  await tab(page, HAND).locator("[data-tab-close]").click();
  await expect(tabs(page)).toHaveCount(1);
  expect(await openName(page)).toBe("shop");
  await page.getByTestId("project-tab-add").click();
  await expect(menu.getByRole("menuitem")).toHaveCount(3);
});

test("names stand whole while there is room, then stay apart, and no cross or path lies over a name", async ({ page }) => {
  const whole = ["shop", "oh-my-ontology-feat-git-merge-branch", "oh-my-ontology-fix-git-merge-branch", "game", "oh-my-ontology-docs-git-merge-branch"];
  const long = whole.map((name) => `${HOME}/${name}`);
  const written = () => tabs(page).evaluateAll((all) => all.map((one) => (one.textContent ?? "").trim()));
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, long, { withTabs: long });
  await arrivedIn(page, "shop");
  expect(await written()).toEqual(whole);
  await expect(page.getByTestId("project-tabs-more")).toHaveCount(0);

  await page.setViewportSize({ width: 1040, height: 760 });
  await expect.poll(written).toEqual(["shop", "…feat-git-merge-branch", "…fix-git-merge-branch", "game", "…docs-git-merge-branch"]);
  const apart = await tabs(page).evaluateAll((all) =>
    all.map((one) => one.querySelector("[data-tab-close]")!.getBoundingClientRect().left - one.querySelector("[data-label]")!.getBoundingClientRect().right),
  );
  for (const gap of apart) expect(gap, "the cross has its own room").toBeGreaterThanOrEqual(0);
  const crossOf = (folder: string) => tab(page, folder).locator("[data-tab-close]");
  await expect(crossOf(long[0]!), "the open tab shows its cross").toHaveCSS("opacity", "1");
  await expect(crossOf(long[3]!)).toHaveCSS("opacity", "0");

  // A press opens the project and leaves nothing over the branch under it, nor does a name that is whole.
  const hint = page.getByRole("tooltip");
  await tab(page, long[3]!).click();
  await arrivedIn(page, "game");
  await expect(tab(page, long[3]!)).toBeFocused();
  await expect(hint).toHaveCount(0);
  // A cut name says its path.
  await tab(page, long[1]!).hover();
  await expect(hint).toHaveText("~/dev/oh-my-ontology-feat-git-merge-branch");
});

test("closing the open project goes back to the one before it, and a middle click closes a tab", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: THREE });
  await arrivedIn(page, "shop");
  await tab(page, HAND).click();
  await arrivedIn(page, "quiet-hand");
  await tab(page, HAND).locator("[data-tab-close]").click();
  await arrivedIn(page, "shop");
  expect(await names(page)).toEqual(["shop", "game"]);
  await tab(page, GAME).click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(1);
  expect(await openName(page)).toBe("shop");
});

test("a tab is dragged past its neighbour, and Escape puts it back", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: THREE });
  await arrivedIn(page, "shop");
  const middleOf = async (folder: string) => {
    const box = (await tab(page, folder).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const [from, to] = [await middleOf(HAND), await middleOf(SHOP)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x - 10, to.y, { steps: 8 });
  await expect(tab(page, HAND).locator("[data-tab-close]"), "nothing rides along").toBeHidden();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await names(page)).toEqual(["shop", "game", "quiet-hand"]);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x - 10, to.y, { steps: 8 });
  await page.mouse.up();
  expect(await names(page)).toEqual(["quiet-hand", "shop", "game"]);
  expect(await openName(page)).toBe("shop");
});

test("the row stands still while a folder opens, and each project opens on the place it was left on", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: THREE, latency: NATIVE_LATENCY_MS });
  await arrivedIn(page, "shop");
  await goToPlace(page, "ontology");
  await expect(page).toHaveURL(/tab=ontology/);

  await page.evaluate(() => {
    const seen = new Set<string>();
    (window as unknown as { __rows: Set<string> }).__rows = seen;
    const look = () => {
      seen.add([...document.querySelectorAll('[data-testid="project-tab"]')].map((one) => `${one.getAttribute("data-project")}@${Math.round(one.getBoundingClientRect().left * 10)}`).join(" "));
      requestAnimationFrame(look);
    };
    look();
  });
  await tab(page, GAME).click();
  await expect(tab(page, GAME)).toHaveAttribute("aria-busy", "true");
  await arrivedIn(page, "game");
  expect(await page.evaluate(() => [...(window as unknown as { __rows: Set<string> }).__rows]), "every frame shows one row, at one place").toHaveLength(1);
  await goToPlace(page, "history");
  await tab(page, SHOP).click();
  await arrivedIn(page, "shop");
  await expect(page).toHaveURL(/tab=ontology/);
  await tab(page, GAME).click();
  await arrivedIn(page, "game");
  await expect(page).toHaveURL(/tab=history/);
});

test("with no other project known, one press asks for the folder", async ({ page }) => {
  await openGitOn(page, [SHOP], { unknown: [GAME] });
  await arrivedIn(page, "shop");
  await chooseDesktopFolder(page, null, GAME);
  const add = page.getByTestId("project-tab-add");
  await add.click();
  await expect(page.getByTestId("project-tab-add-menu")).toHaveCount(0);
  await expect(add, "a cancelled panel changes nothing").toHaveText("Add project");
  await add.click();
  await arrivedIn(page, "game");
  expect(await names(page)).toEqual(["shop", "game"]);
});

test("another press while a folder opens wins", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: THREE });
  await arrivedIn(page, "shop");
  await holdDesktopReads(page, Object.keys(storefrontFiles()));
  await tab(page, GAME).click();
  await expect(tab(page, GAME)).toHaveAttribute("aria-busy", "true");
  await tab(page, HAND).click();
  await expect(tab(page, HAND)).toHaveAttribute("aria-busy", "true");
  await releaseDesktopReads(page);
  await arrivedIn(page, "quiet-hand");
  expect(await names(page)).toEqual(["shop", "game", "quiet-hand"]);
});

test("a folder that is gone or was taken off the list has no tab", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const gone = `${HOME}/gone`;
  await openGitOn(page, THREE, { withTabs: [gone, SHOP, `${HOME}/off-the-list`, GAME], gone: [gone] });
  await arrivedIn(page, "shop");
  await expect.poll(() => names(page)).toEqual(["shop", "game"]);
  await page.getByTestId("project-tab-add").click();
  await expect(page.getByTestId("project-tab-add-menu").getByRole("menuitem")).toHaveText([/^quiet-hand/, "Choose another folder…"]);
});

test("Command O opens the switcher under the open tab, and a folder opened there gets a tab", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: [SHOP, GAME] });
  await arrivedIn(page, "shop");
  await tab(page, SHOP).focus();
  await page.keyboard.press("ControlOrMeta+o");
  const switcher = page.getByTestId("vault-switch-popover");
  await expect(switcher).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(switcher).toHaveCount(0);
  await expect(tab(page, SHOP)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+o");
  await switcher.getByTestId("recent-vault-open").filter({ hasText: "quiet-hand" }).click();
  await arrivedIn(page, "quiet-hand");
  expect(await names(page)).toEqual(["shop", "game", "quiet-hand"]);
});

test("twenty projects at 1040 stand behind one press, which finds any of them", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 760 });
  const twenty = Array.from({ length: 20 }, (_, index) => `${HOME}/project-number-${index + 1}`);
  await openGitOn(page, twenty, { withTabs: twenty.slice(0, 19) });
  await arrivedIn(page, "project-number-1");
  const shown = await tabs(page).count();
  expect(shown).toBeGreaterThan(2);
  const more = page.getByTestId("project-tabs-more");
  await expect(more).toHaveText(`${19 - shown} more`);
  const overflow = () =>
    page.evaluate(() => {
      const row = document.querySelector("[data-page-header-row]")!;
      const add = document.querySelector('[data-testid="project-tab-add"]')!.getBoundingClientRect();
      return { row: row.scrollWidth - row.clientWidth, page: document.documentElement.scrollWidth - innerWidth, past: add.right > innerWidth - 20 };
    });
  expect(await overflow()).toEqual({ row: 0, page: 0, past: false });

  await more.click();
  await page.keyboard.type("number-20");
  await expect(page.getByTestId("project-tabs-more-list").getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await arrivedIn(page, "project-number-20");
  expect(await overflow()).toEqual({ row: 0, page: 0, past: false });
  await expect(tab(page, twenty[0]!)).toBeVisible();
});

test("Back over a change of project opens the one that was left, on its place", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await openGitOn(page, THREE, { withTabs: THREE });
  await arrivedIn(page, "shop");
  await goToPlace(page, "history");
  await goToPlace(page, "ontology");
  await tab(page, GAME).click();
  await arrivedIn(page, "game");
  await goToPlace(page, "history");

  await page.goBack();
  await page.goBack();
  await arrivedIn(page, "shop");
  await expect(page).toHaveURL(/tab=ontology/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=history/);
  expect(await openName(page)).toBe("shop");
  await page.goForward();
  await page.goForward();
  await arrivedIn(page, "game");
  expect(await names(page), "a step moves no tab").toEqual(["shop", "game", "quiet-hand"]);

  // The tab of the project a step leads to was closed: the open one stays, and the step names nothing of the other.
  await tab(page, SHOP).hover();
  await tab(page, SHOP).locator("[data-tab-close]").click();
  await page.goBack();
  await expect(page).not.toHaveURL(/tab=ontology/);
  expect(await openName(page)).toBe("game");
});
