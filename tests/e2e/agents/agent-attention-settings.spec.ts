import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";

/**
 * The Notifications pane's test send on the faked app runtime. The attention commands are answered
 * here, over the shared harness, so the spec proves what the page asked the app and that nothing was
 * sent before the person pressed. The rows' states and wording are proven in
 * `AgentActivitySettings.test.tsx`.
 */

async function openNotifications(page: Page) {
  await installDesktopRailRuntime(page);
  await page.addInitScript(() => {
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
      if (command === "attention_readiness") return Promise.resolve({ platform: "macos", notifications: "available" });
      if (command === "attention_window_focused") return Promise.resolve(true);
      return Promise.resolve(null);
    };
  });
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

test.describe("when Atlas is in the background", () => {
  test("sends a test on the press and says where to allow Atlas if no banner appeared", async ({ page }) => {
    await openNotifications(page);
    expect((await attentionCalls(page)).map((call) => call.command)).not.toContain("attention_notify");
    await page.getByTestId("app-settings-attention-test-send").click();
    await expect(page.getByTestId("app-settings-attention-test-status")).toHaveText(
      "Sent. If no banner appeared, allow Atlas in System Settings › Notifications.",
    );
    const commands = (await attentionCalls(page)).map((call) => call.command);
    expect(commands).toEqual(expect.arrayContaining(["attention_notify", "attention_request"]));
    const sent = (await attentionCalls(page)).find((call) => call.command === "attention_notify");
    expect(sent?.args).toEqual({ title: "Atlas can reach you", body: "This is how Atlas tells you an agent needs you." });
  });
});
