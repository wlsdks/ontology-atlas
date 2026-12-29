import { expect, test, type Page } from "@playwright/test";

import { branchLike, refsWith } from "../helpers/repository-refs";
import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { NEW_WORKTREE } from "./system-keys";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { failOnConsoleNoise, openWorkStatus, REPO_ROOT } from "./work-status-bridge";

/**
 * The window for a new worktree, with the bridge stubbed: what only a drawn page can show. What each press
 * starts is proven in `src/views/work-status/ui/work/new-worktree/DeskForm.test.tsx`.
 */

const LONG = "feat/checkout-address-autocomplete-for-postal-codes-in-every-country-we-ship-to";
const [works] = FIVE.slice(0, 1).map(inAtlas);

const REFS = refsWith({
  branches: [
    branchLike("main", "1".padStart(40, "0"), { isCurrent: true }),
    branchLike(works!.branch, "2".padStart(40, "0"), { openIn: `${REPO_ROOT}/.claude/worktrees/${works!.branch.replaceAll("/", "-")}`, openInWorktreeId: works!.branch.replaceAll("/", "-") }),
    branchLike(LONG, "3".padStart(40, "0"), { committedAt: "2026-12-27T09:00:00.000Z" }),
    ...Array.from({ length: 30 }, (_, i) => branchLike(`feat/part-${i}`, String(100 + i).padStart(40, "0"))),
  ],
  remotes: [{ name: "origin", branches: [{ name: "fix/theirs", hash: "9".padStart(40, "0"), subject: "from a teammate", committedAt: null }], leftOut: 0 }],
});

async function open(page: Page, size: { width: number; height: number }, hasTask = true) {
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, [works!]);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...size, sessions: world.sessions, tasks: hasTask ? [taskOf(nowMs, works!)] : [], refs: REFS });
}

const dialog = (page: Page) => page.getByTestId("new-worktree");

test.describe("A new worktree", () => {
  failOnConsoleNoise();

  for (const size of [{ width: 1040, height: 720 }, { width: 1728, height: 1085 }]) {
    test(`stands whole at ${size.width} x ${size.height}, and only its foot moves for the list of branches`, async ({ page }) => {
      await open(page, size);
      await page.keyboard.press(NEW_WORKTREE);
      await expect(page.getByTestId("work-box-text")).toBeFocused();
      const text = page.getByTestId("work-box-text");
      const before = (await text.boundingBox())!;
      await page.getByTestId("new-worktree-there").click();
      await page.getByTestId("new-worktree-choose").click();
      await expect(page.getByTestId("new-worktree-find")).toBeFocused();
      expect(await text.boundingBox(), "the request stays where it is").toEqual(before);
      const box = (await dialog(page).boundingBox())!;
      expect(box.y + box.height, "the window ends inside the screen").toBeLessThanOrEqual(size.height);
      expect(await dialog(page).evaluate((element) => element.scrollWidth - element.clientWidth), "a long name passes no edge").toBe(0);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("new-worktree-branches")).toBeHidden();
      await expect(page.getByTestId("new-worktree-choose"), "the first Escape closes the list alone").toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toBeHidden();
    });
  }

  test("offers who works in it over the window's edge, and keeps the words of a window that was closed", async ({ page }) => {
    await open(page, { width: 1040, height: 720 });
    await page.getByTestId("work-new").click();
    await expect(page.getByTestId("work-box-text")).toBeFocused();
    await page.keyboard.type("Fix the coupon");
    await page.getByTestId("new-worktree-agent").getByRole("button").or(page.locator("button[data-testid=new-worktree-agent]")).first().click();
    const terminalOnly = page.getByRole("option", { name: "Terminal only" });
    await terminalOnly.click();
    await expect(page.getByTestId("new-worktree-note")).toHaveText("Your text only names the branch and its row");
    await expect(page.getByTestId("work-box-text"), "the keys go on after the choice").toBeFocused();
    await page.getByTestId("new-worktree-close").click();
    await expect(dialog(page)).toBeHidden();
    await page.keyboard.press(NEW_WORKTREE);
    await expect(page.getByTestId("work-box-text")).toHaveValue("Fix the coupon");
  });

  test("opens over another screen too, where the key leaves the person on that screen", async ({ page }) => {
    await open(page, { width: 1440, height: 900 });
    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-changes").click();
    await expect(page).toHaveURL(/\/en\/changes\//);
    await expect(page.getByTestId("work-list")).toBeHidden();
    await page.keyboard.press(NEW_WORKTREE);
    await expect(page.getByTestId("work-box-text")).toBeFocused();
    await expect(page).toHaveURL(/\/en\/changes\//);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
  });

  test("opens by its key over the terminal that Work is where nothing was started, which has the typing again after it", async ({ page }) => {
    await open(page, { width: 1440, height: 900 }, false);
    const terminal = page.getByTestId("work-project").getByRole("textbox");
    await expect(terminal).toBeFocused();
    await page.keyboard.press(NEW_WORKTREE);
    await expect(page.getByTestId("work-box-text")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(terminal).toBeFocused();
  });
});
