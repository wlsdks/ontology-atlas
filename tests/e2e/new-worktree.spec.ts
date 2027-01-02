import { expect, test, type Page } from "@playwright/test";

import { branchLike, refsWith } from "../helpers/repository-refs";
import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { waitForBoxStill } from "./settle";
import { NEW_WORKTREE } from "./system-keys";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { bridgeCalls, failOnConsoleNoise, openWorkStatus, REPO_ROOT } from "./work-status-bridge";

/**
 * Where a new task starts, with the bridge stubbed: what only a drawn page can show. What each press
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
/** By its key over another screen: in Work the page itself asks. */
async function openWindow(page: Page) {
  await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-changes").click();
  await expect(page.getByTestId("work-list")).toBeHidden();
  await page.keyboard.press(NEW_WORKTREE);
  await expect(page.getByTestId("work-box-text")).toBeFocused();
}

test.describe("A new task", () => {
  failOnConsoleNoise();

  for (const size of [{ width: 1040, height: 720 }, { width: 1728, height: 1085 }]) {
    test(`stands whole at ${size.width} x ${size.height}, and the list of branches hangs from its choice`, async ({ page }) => {
      await open(page, size);
      await openWindow(page);
      const text = page.getByTestId("work-box-text");
      const before = (await text.boundingBox())!;
      const branch = page.getByTestId("new-worktree-choose");
      await branch.click();
      await expect(page.getByTestId("new-worktree-find")).toBeFocused();
      const options = page.getByTestId("new-worktree-choose-options");
      await waitForBoxStill(options);
      expect(await text.boundingBox(), "the request stays where it is").toEqual(before);
      for (const [what, box] of [["the window", (await dialog(page).boundingBox())!], ["the choices", (await options.boundingBox())!]] as const) {
        expect(box.y, `${what} starts inside the screen`).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height, `${what} ends inside the screen`).toBeLessThanOrEqual(size.height);
      }
      const [chip, hanging] = [(await branch.boundingBox())!, (await options.boundingBox())!];
      expect(hanging.y - chip.y - chip.height, "it hangs under the box its choice stands in").toBeCloseTo(14, 0);
      expect(await options.evaluate((element) => element.scrollWidth - element.clientWidth), "a long name passes no edge").toBe(0);
      await page.keyboard.press("Escape");
      await expect(options).toBeHidden();
      await expect(branch, "the first Escape closes the list alone").toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toBeHidden();
    });
  }

  test("keeps the words of a window that was closed, and Work asks with the same", async ({ page }) => {
    await open(page, { width: 1040, height: 720 });
    await openWindow(page);
    await page.keyboard.type("Fix the coupon");
    await page.getByTestId("new-worktree-agent").click();
    await page.getByTestId("new-worktree-terminal-only").click();
    await expect(page.getByTestId("new-worktree-note")).toHaveText("Your text only names the branch and its row");
    await expect(page.getByTestId("work-box-text"), "the keys go on after the choice").toBeFocused();
    await page.getByTestId("new-worktree-close").click();
    await expect(dialog(page)).toBeHidden();
    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click();
    await expect(page.getByTestId("work-list")).toBeVisible();
    await page.keyboard.press(NEW_WORKTREE);
    await expect(page.getByTestId("work-new-task").getByTestId("work-box-text")).toHaveValue("Fix the coupon");
    await expect(dialog(page), "Work has the page itself").toHaveCount(0);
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

  test("is where Work begins, over the terminal of the project, which keeps its shell large and at the foot", async ({ page }) => {
    await open(page, { width: 1440, height: 900 }, false);
    const text = page.getByTestId("work-box-text");
    await expect(text).toBeFocused();
    const shell = page.getByTestId("work-project").getByRole("textbox");
    await expect(shell).toBeAttached();
    const opened = async () => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_attach").length;
    await expect.poll(opened).toBe(1);
    await page.keyboard.type("Fix the coupon");
    const foot = (await page.getByTestId("work-project").boundingBox())!;
    await page.getByTestId("work-terminal-enlarge").click();
    await expect(shell).toBeFocused();
    expect((await page.getByTestId("work-project").boundingBox())!.height).toBeGreaterThan(foot.height * 3);
    await page.getByTestId("work-terminal-shrink").click();
    await expect(text).toHaveValue("Fix the coupon");
    await expect(text).toBeFocused();
    expect(await opened(), "one shell throughout").toBe(1);
    await page.getByTestId("work-terminal-enlarge").click();
    await page.keyboard.press(NEW_WORKTREE);
    await expect(text).toBeFocused();
    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-changes").click();
    await expect(text).toHaveCount(0);
    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click();
    await expect(text).toHaveValue("Fix the coupon");
  });

  test("going on with a branch chooses it, and moves no row of recent work", async ({ page }) => {
    const world = monitorWorld(Date.now(), [works!]);
    const rows = world.rows.map((row) => ({ ...row, agentProcesses: [] }));
    await openWorkStatus(page, rows, world.activity, { system: "macos", width: 1440, height: 900, sessions: [], tasks: [], refs: REFS });
    const row = page.getByTestId("work-recent-row").filter({ hasText: works!.branch });
    await expect(row).toBeVisible();
    await waitForBoxStill(row);
    const before = (await row.boundingBox())!;
    await row.click();
    await page.getByTestId("work-recent-act").click();
    await expect(page.getByTestId("new-worktree-choose")).toContainText(works!.branch);
    await expect(page.getByTestId("new-worktree-note")).toBeVisible();
    expect(await row.boundingBox()).toEqual(before);
  });

  test("gives a task to Codex, which the list and the open task then name without its maker's mark", async ({ page }) => {
    const nowMs = Date.now();
    const world = monitorWorld(nowMs, [works!]);
    const onCodex = taskOf(nowMs, works!, { program: "codex" });
    await openWorkStatus(page, world.rows, world.activity, { system: "macos", width: 1040, height: 720, sessions: [], tasks: [onCodex], refs: REFS, hasCodex: true });
    const row = page.getByTestId("work-row").first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.getByTestId("work-row-agent")).toHaveText("Codex");
    await expect(page.locator('img[src*="codex"], [style*="codex"]')).toHaveCount(0);
    await openWindow(page);
    await page.keyboard.type("Fix the coupon");
    const choice = page.getByTestId("new-worktree-agent");
    await choice.click();
    await expect(page.getByTestId("new-worktree-hooks-note")).toBeVisible();
    await page.getByTestId("new-worktree-other-agent").click();
    await expect(choice).toHaveText("Codex");
    await expect(page.getByTestId("work-box-text"), "the keys go on after the choice").toBeFocused();
    await choice.click();
    const options = page.getByTestId("new-worktree-agent-options");
    await waitForBoxStill(options);
    const box = (await options.boundingBox())!;
    expect(box.y + box.height, "the choices end inside the screen").toBeLessThanOrEqual(720);
  });
});
