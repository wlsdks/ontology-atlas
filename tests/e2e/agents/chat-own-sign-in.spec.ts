import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { MAP_CHAT_DOOR } from "../map-chat-door";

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
      if (command === "acp_setup_plan") {
        const signIn = asked.signedIn ? "app" : "signed-out";
        return {
          runtimeId: "claude-acp",
          facts: { program: true, runtime: "found", signIn, atlasInstalled: asked.signedIn, removes: { program: false, node: false, signIn: asked.signedIn ? "app" : "none" }, pastChats: true },
          steps: asked.signedIn ? [] : [{ kind: "sign-in", version: null, size: null, commands: [] }],
          downloadBytes: 0, diskBytes: 0, running: false, signingIn: false, progress: null, lastFailure: null,
        };
      }
      if (command === "acp_setup_signed_in") return asked.signedIn ? "signedIn" : "waiting";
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
  test(`at ${width}×${height} the chat leads to Agents to sign in, and the typed words wait for Send`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seedFirstRunSeen(page);
    await installLibraryWorkHarness(page, {});
    await signedOut(page);
    await openFolderFromFirstRun(page, "ko");
    await page.goto("/ko/?guides=off&e2e=1");
    await page.getByTestId(MAP_CHAT_DOOR).click();
    const words = "결제가 실패하면 몇 번까지 다시 시도하는지 알려 줘.";
    const box = page.getByTestId("acp-chat-panel").getByRole("textbox");
    await expect(page.getByTestId("acp-chat-needs-connecting")).toBeVisible();
    await box.fill(words);
    await expect(page.getByTestId("acp-chat-send")).toBeDisabled();
    await expect(box).toBeInViewport({ ratio: 1 });
    await test.info().attach(`chat-${width}`, { body: await page.screenshot(), contentType: "image/png" });

    await page.getByTestId("connect-in-agents").click();
    await expect(page.getByTestId("agents-plate-claude-acp")).toBeVisible();
    for (const way of ["plan", "sso"]) await expect(page.getByTestId(`sign-in-way-${way}`)).toBeInViewport({ ratio: 1 });
    await test.info().attach(`agents-${width}`, { body: await page.screenshot(), contentType: "image/png" });
    expect(await page.evaluate(() => (window as unknown as SignInWindow).__signIn.ways)).toEqual([]);
    await page.getByTestId("sign-in-way-sso").click();
    await expect(page.getByTestId("agents-plate-claude-acp")).toHaveAttribute("data-chat-state", "waiting");
    await page.evaluate(() => (window as unknown as SignInWindow).__signIn.finish?.());
    expect(await page.evaluate(() => (window as unknown as SignInWindow).__signIn.ways)).toEqual(["sso"]);
    await page.getByTestId("app-settings-runtime-chat-claude-acp").click();

    await expect(box).toHaveValue(words);
    await expect(page.getByTestId("acp-chat-send")).toBeEnabled();
    await expect(page.getByTestId("acp-chat-transcript").getByText(words)).toHaveCount(0);
    await page.getByTestId("acp-chat-send").click();
    await expect(page.getByTestId("acp-chat-transcript").getByText(words)).toHaveCount(1);
  });
}
