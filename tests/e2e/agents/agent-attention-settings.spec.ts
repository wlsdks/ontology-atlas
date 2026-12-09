import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";

/**
 * The Notifications pane's "When Atlas is in the background" rows on the faked app runtime. The
 * attention commands are answered here, over the shared harness, so a spec proves what the page
 * asked the app and that nothing was asked before the person pressed.
 */

interface AttentionStub {
  platform: "macos" | "windows";
  notifications: "granted" | "denied" | "prompt";
  /** The notification command fails, as a missing plugin would. */
  refuseNotify?: boolean;
}

async function openNotifications(page: Page, stub: AttentionStub) {
  await installDesktopRailRuntime(page);
  await page.addInitScript((answers: AttentionStub) => {
    const target = window as unknown as {
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      __attentionCalls: { command: string; args: Record<string, unknown> }[];
    };
    const calls: { command: string; args: Record<string, unknown> }[] = [];
    target.__attentionCalls = calls;
    const harness = target.__TAURI_INTERNALS__.invoke.bind(target.__TAURI_INTERNALS__);
    target.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
      if (!command.startsWith("attention_")) return harness(command, args);
      calls.push({ command, args });
      if (command === "attention_readiness") return Promise.resolve({ platform: answers.platform, notifications: answers.notifications });
      if (command === "attention_allow_notifications") return Promise.resolve(answers.notifications === "denied" ? "denied" : "granted");
      if (command === "attention_notify") return answers.refuseNotify ? Promise.reject(new Error("plugin missing")) : Promise.resolve(null);
      if (command === "attention_window_focused") return Promise.resolve(true);
      return Promise.resolve(null);
    };
  }, stub);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1040, height: 720 });
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.locator('[data-testid="app-settings-trigger"]:visible').click();
  await expect(page.getByTestId("app-settings-popover")).toBeVisible();
  await page.getByTestId("app-settings-nav-notify").click();
  await expect(page.getByTestId("app-settings-agent-attention")).toBeVisible();
}

const attentionCalls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __attentionCalls: { command: string; args: Record<string, unknown> }[] }).__attentionCalls);

const row = (page: Page, id: string) => page.getByTestId(`app-settings-${id}`);

test.describe("when Atlas is in the background", () => {
  test("draws every moment and delivery on, and asks the system nothing until a press", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "prompt" });
    for (const id of ["attention-waiting", "attention-finished", "attention-failed", "attention-system-notification", "attention-dock"]) {
      await expect(row(page, id).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    }
    await expect(row(page, "attention-dock")).toContainText("Dock bounce");
    await expect(row(page, "attention-system-notification")).toContainText("asks once");
    expect((await attentionCalls(page)).map((call) => call.command)).not.toContain("attention_allow_notifications");
  });

  test("sends a test on the press and states the result in the row", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "prompt" });
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).toHaveText(/^Sent\. .*System Settings › Notifications/);
    const commands = (await attentionCalls(page)).map((call) => call.command);
    expect(commands).toEqual(expect.arrayContaining(["attention_allow_notifications", "attention_notify", "attention_request"]));
    const sent = (await attentionCalls(page)).find((call) => call.command === "attention_notify");
    expect(sent?.args).toEqual({ title: "Atlas can reach you", body: "This is how Atlas tells you an agent needs you." });
  });

  test("names the Windows place to allow notifications when the system blocks them", async ({ page }) => {
    await openNotifications(page, { platform: "windows", notifications: "denied", refuseNotify: true });
    await expect(row(page, "attention-system-notification")).toContainText("Settings › System › Notifications");
    await expect(row(page, "attention-dock")).toContainText("Taskbar flash");
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).toHaveText(/did not accept it/);
  });

  test("stores a turned-off moment and resets it to on", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "granted" });
    await row(page, "attention-finished").getByRole("radio", { name: "Off" }).click();
    expect(await page.evaluate(() => window.localStorage.getItem("atlas.agentAttention.finished"))).toBe("off");
    await page.getByTestId("app-settings-agent-attention-reset").click();
    await expect(row(page, "attention-finished").getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("app-settings-agent-attention-reset")).toHaveCount(0);
  });

  test("finds the rows from the settings search by notification words", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "granted" });
    await page.getByTestId("app-settings-search").fill("dock");
    await expect(page.getByTestId("app-settings-search-results")).toContainText("Dock bounce or taskbar flash");
  });
});
