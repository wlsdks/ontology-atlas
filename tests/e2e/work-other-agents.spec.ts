import { expect, test, type Page } from "@playwright/test";

import type { StartedTask, ToldByAgent } from "../../src/shared/lib/started-work/started-work-link";
import { FIVE, monitorWorld } from "./monitor-sessions-fixture";
import { waitForBoxStill } from "./settle";
import { inAtlas, taskOf } from "./work-screen-fixture";
import { bridgeCalls, failOnConsoleNoise, openWorkStatus } from "./work-status-bridge";

/** A task given to an agent other than Claude Code: who can be picked, and what its row and its cards say once it runs. */

const MINUTE = 60_000;
const [works] = FIVE.slice(0, 1).map(inAtlas);
const NARROW = { width: 1040, height: 720 };

interface World { agentsHere?: string[]; hasCodex?: boolean; task?: (now: number) => Partial<StartedTask>; told?: (now: number) => Partial<ToldByAgent> }

async function open(page: Page, { agentsHere, hasCodex, task, told }: World, size = { width: 1728, height: 1085 }) {
  const now = Date.now();
  const world = monitorWorld(now, []);
  const given = taskOf(now, works!);
  const changed: StartedTask = {
    ...given,
    account: null,
    startedAt: now - 10 * MINUTE,
    otherAgent: { id: "copilot", name: "GitHub Copilot", tellsByItself: true, opened: null },
    terminals: given.terminals.map((terminal) => ({ ...terminal, told: { state: null, since: null, drewAt: now - 3 * MINUTE, ...told?.(now) } })),
    ...task?.(now),
  };
  const tasks = [{ ...changed, program: changed.otherAgent!.id }];
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", ...size, sessions: world.sessions, tasks, agentsHere, hasCodex });
}

const agent = (page: Page) => page.getByTestId("new-worktree-agent");
const aboutAgent = (page: Page) => page.getByTestId("new-worktree-about-agent");
async function pickAgent(page: Page) {
  await page.getByTestId("work-new").first().click();
  await page.getByTestId("work-box-text").fill("Add a period filter");
  await agent(page).click();
}

test.describe("A task for another agent", () => {
  failOnConsoleNoise();

  test("tells those that tell from those to look at, and starts the one that was picked", async ({ page }) => {
    await open(page, { agentsHere: ["copilot", "opencode"], hasCodex: true });
    await pickAgent(page);
    const group = page.getByRole("radiogroup", { name: "Agent" });
    await expect(group.getByTestId("new-worktree-other-agent"), "read once the computer has answered").toHaveCount(3);
    const order = await group.innerText();
    const at = (words: string) => order.indexOf(words);
    expect([at("Tell you when they end or ask"), at("Codex"), at("GitHub Copilot"), at("You look whether they ended or ask"), at("OpenCode")].every((place, i, all) => place >= 0 && (i === 0 || place > all[i - 1]!)), order).toBe(true);
    await expect(group.getByText("Antigravity"), "one that is not here is no choice").toHaveCount(0);

    await group.locator('[data-agent="opencode"]').click();
    await expect(agent(page)).toHaveText("OpenCode");
    await expect(page.getByTestId("new-worktree-note")).toContainText("without asking");
    await page.getByTestId("work-box-start").click();
    await expect.poll(async () => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "started_work_start").map(({ args }) => args)).toEqual([expect.stringContaining('"otherAgent":"opencode"')]);
    await expect(page.getByTestId("work-row"), "it stands in the list beside the other").toHaveCount(2);
    await expect(page.getByTestId("work-row").filter({ hasText: "OpenCode" })).toContainText("Look at its terminal");
    await expect(page.getByTestId("work-trust")).toContainText("starts on what you wrote");
  });

  test("ends the choices inside a small window, however many agents are here", async ({ page }) => {
    await open(page, { agentsHere: ["copilot", "opencode", "antigravity"], hasCodex: true }, { width: 1040, height: 720 });
    await pickAgent(page);
    const options = page.getByTestId("new-worktree-agent-options");
    await waitForBoxStill(options);
    const box = (await options.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(720);
    await page.getByTestId("new-worktree-terminal-only").click();
    await expect(agent(page), "the last one is reached").toContainText("Terminal only");
  });

  test("asks for the next words where it was opened again without any", async ({ page }) => {
    await open(page, { task: (now) => ({ otherAgent: { id: "copilot", name: "GitHub Copilot", tellsByItself: true, opened: { at: now, hasWords: false } } }) });
    await expect(page.getByTestId("work-trust")).toHaveText("Write what to do next in the terminal.");
  });

  for (const size of [NARROW, { width: 1728, height: 1085 }]) {
    test(`finds one by its name and says why it is not started, at ${size.width} x ${size.height}`, async ({ page }) => {
      await open(page, { agentsHere: [] }, size);
      await pickAgent(page);
      await page.getByTestId("new-worktree-find-agent").click();
      const name = page.getByTestId("new-worktree-agent-name");
      await expect(name).toBeFocused();
      const list = page.getByTestId("new-worktree-agent-options");
      await waitForBoxStill(list);
      const box = (await list.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, "the list ends inside the screen").toBeLessThanOrEqual(size.height);
      await name.fill("curs");
      await expect(page.getByTestId("new-worktree-found-agent")).toHaveCount(1);
      await page.keyboard.press("Enter");
      await expect(aboutAgent(page)).toContainText("Atlas does not start it for you");
      await expect(page.getByTestId("new-worktree-install"), "nothing to install for one that is not started").toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(name, "what was typed stays").toHaveValue("curs");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("new-worktree-find-agent")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      await expect(page.getByTestId("work-box-text"), "nothing that was written is lost").toHaveValue("Add a period filter");
    });
  }

  test("installs one with its maker's command, shown first, and picks it once it is there", async ({ page }) => {
    await open(page, { agentsHere: [] });
    await pickAgent(page);
    await page.getByTestId("new-worktree-find-agent").click();
    await page.locator('[data-agent="copilot"]').click();
    await expect(page.getByTestId("new-worktree-install-line")).toHaveText("npm install -g @github/copilot");
    await page.getByTestId("new-worktree-install").click();
    await expect(aboutAgent(page).getByText("Installing", { exact: true })).toBeVisible();
    await page.evaluate(() => (window as unknown as { __workStatusInstalls: (id: string) => void }).__workStatusInstalls("copilot"));
    await expect(agent(page)).toHaveText("GitHub Copilot");
    await agent(page).click();
    await expect(page.getByRole("radio", { name: "GitHub Copilot" }), "the list opens with it chosen").toBeChecked();
  });

  test("says of a silent one that nobody knows, and gives the last signs of life", async ({ page }) => {
    await open(page, { task: () => ({ otherAgent: { id: "antigravity", name: "Antigravity", tellsByItself: false, opened: null } }) });
    await page.getByTestId("work-row").first().click();
    await expect(page.getByTestId("work-task-state").first()).toContainText("State unknown");
    const card = page.getByTestId("work-told");
    await expect(card).toContainText("This agent does not say when it is done");
    await expect(card).toContainText("3 min");
  });

  test("asks for a sign-in in its row and keeps the words at hand", async ({ page }) => {
    await open(page, { told: (now) => ({ state: "waitsForSignIn", since: now - 2 * MINUTE }), task: () => ({ unsent: "Add a period filter" }) }, NARROW);
    await page.getByTestId("work-row").first().click();
    await expect(page.getByTestId("work-task-state").first()).toContainText("Needs sign-in");
    await expect(page.getByRole("button", { name: "Copy message" })).toBeVisible();
  });
});
