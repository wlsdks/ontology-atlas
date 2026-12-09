import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";

/**
 * The Notifications pane's "When Atlas is in the background" rows on the faked app runtime. The
 * attention commands are answered here, over the shared harness, so a spec proves what the page
 * asked the app and that nothing was asked before the person pressed.
 */

interface AttentionStub {
  platform: "macos" | "windows";
  /** Whether the notification part loaded; the app reads no system permission. */
  notifications: "available" | "unavailable";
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
  test("draws every moment and delivery on, and sends nothing until a press", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "available" });
    for (const id of ["attention-waiting", "attention-finished", "attention-failed", "attention-system-notification", "attention-dock"]) {
      await expect(row(page, id).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    }
    await expect(row(page, "attention-dock")).toContainText("Dock bounce");
    await expect(row(page, "attention-system-notification")).toContainText("follow your system's settings");
    const commands = (await attentionCalls(page)).map((call) => call.command);
    expect(commands).not.toContain("attention_notify");
    expect(commands).not.toContain("attention_request");
  });

  test("sends a test on the press and says where to allow Atlas if no banner appeared", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "available" });
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).toHaveText(
      "Sent. If no banner appeared, allow Atlas in System Settings › Notifications.",
    );
    const commands = (await attentionCalls(page)).map((call) => call.command);
    expect(commands).toEqual(expect.arrayContaining(["attention_notify", "attention_request"]));
    const sent = (await attentionCalls(page)).find((call) => call.command === "attention_notify");
    expect(sent?.args).toEqual({ title: "Atlas can reach you", body: "This is how Atlas tells you an agent needs you." });
  });

  test("words the Windows result, and a refused send, in the row", async ({ page }) => {
    await openNotifications(page, { platform: "windows", notifications: "available", refuseNotify: true });
    await expect(row(page, "attention-dock")).toContainText("Taskbar flash");
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).toHaveText(/^Windows did not accept it\. .*Settings › System › Notifications/);
  });

  test("says when this copy of Atlas cannot send system notifications", async ({ page }) => {
    await openNotifications(page, { platform: "windows", notifications: "unavailable" });
    await expect(row(page, "attention-system-notification")).toContainText("cannot send system notifications");
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).not.toBeEmpty();
    const commands = (await attentionCalls(page)).map((call) => call.command);
    expect(commands).toContain("attention_request");
    expect(commands).not.toContain("attention_notify");
  });

  test("stores a turned-off moment and resets it to on", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "available" });
    await row(page, "attention-finished").getByRole("radio", { name: "Off" }).click();
    expect(await page.evaluate(() => window.localStorage.getItem("atlas.agentAttention.finished"))).toBe("off");
    await page.getByTestId("app-settings-agent-attention-reset").click();
    await expect(row(page, "attention-finished").getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("app-settings-agent-attention-reset")).toHaveCount(0);
  });

  test("finds the rows from the settings search by notification words", async ({ page }) => {
    await openNotifications(page, { platform: "macos", notifications: "available" });
    await page.getByTestId("app-settings-search").fill("dock");
    await expect(page.getByTestId("app-settings-search-results")).toContainText("Dock bounce or taskbar flash");
  });
});
