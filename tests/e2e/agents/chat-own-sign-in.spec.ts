import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
type SignInWindow = Window & {
  __TAURI_INTERNALS__: { invoke: Invoke };
  __signIn: { signedIn: boolean; ways: unknown[]; finish?: () => void };
};

/** Claude was used here before and its folder has no sign-in: Rust refuses the start until a repair signs it in. */
async function signedOut(page: Page) {
  await page.addInitScript(() => {
    const window = globalThis as unknown as SignInWindow;
    const native = window.__TAURI_INTERNALS__.invoke;
    const asked = (window.__signIn = { signedIn: false, ways: [] } as SignInWindow["__signIn"]);
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      if (command === "acp_detect_runtimes") {
        const [claude] = (await native(command, args)) as Record<string, unknown>[];
        return [{ ...claude, id: "claude-acp", state: asked.signedIn ? "ready" : "login-needed", chattedBefore: true }];
      }
      if (command === "acp_start" && !asked.signedIn) throw "sign-in-needed";
      if (command === "acp_setup_plan") return null;
      if (command === "acp_repair") {
        asked.ways.push(args?.way);
        await new Promise<void>((resolve) => { asked.finish = resolve; });
        asked.signedIn = true;
        return [{ id: "login", state: "ok", fixable: false, blocked: false }];
      }
      return native(command, args);
    };
  });
}

for (const [width, height] of [[1440, 900], [1040, 720]] as const) {
  test(`at ${width}×${height} the chat asks how to sign in, and sends the typed words once after it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seedFirstRunSeen(page);
    await installLibraryWorkHarness(page, {});
    await signedOut(page);
    await openFolderFromFirstRun(page, "ko");
    await page.goto("/ko/?guides=off&e2e=1");
    await page.getByTestId("topology-vault-agent-toggle").click();
    const card = page.getByTestId("acp-chat-own-sign-in");
    await expect(card).toBeVisible();

    const box = page.getByTestId("acp-chat-panel").getByRole("textbox");
    await box.fill("결제가 실패하면 몇 번까지 다시 시도하는지 알려 줘.");
    await expect(page.getByTestId("acp-chat-send")).toBeDisabled();
    await expect(card.getByRole("button")).toHaveCount(3);
    for (const way of await card.getByRole("button").all()) await expect(way).toBeInViewport({ ratio: 1 });
    await expect(box).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => (window as unknown as SignInWindow).__signIn.ways)).toEqual([]);
    await test.info().attach(`own-sign-in-${width}`, { body: await page.screenshot(), contentType: "image/png" });

    await page.getByTestId("sign-in-way-sso").click();
    await expect(page.getByTestId("acp-chat-sign-in-waiting")).toBeVisible();
    await test.info().attach(`waiting-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    expect(await page.evaluate(() => (window as unknown as SignInWindow).__signIn.ways)).toEqual(["sso"]);
    await page.evaluate(() => (window as unknown as SignInWindow).__signIn.finish?.());

    await expect(page.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "thinking");
    await expect(card).toHaveCount(0);
    await expect(box).toHaveValue("");
    await expect(page.getByTestId("acp-chat-transcript").getByText("결제가 실패하면")).toHaveCount(1);
  });
}
