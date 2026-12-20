import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { HARNESS_SOURCE_ROOT, HARNESS_VAULT_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/**
 * Harness › Checks › After merge offers one request: find what the checks missed. Nothing is sent
 * before the press, and the press starts the agent the button names and no other. That the sent text is
 * the one shown is `MissedPress.test.tsx`'s.
 */

const FIXTURE = path.join(import.meta.dirname, "fixtures/checks-path");
const PAGES = path.join(import.meta.dirname, "../../fixtures/repeated-fixes");
const SHOTS = process.env.MISSED_SHOTS;

const runtime = (id: string, label: string, state: string) => ({
  id, label, state, verified: true, isolated: true, icon: null, brandInk: null, description: "", website: null, license: null,
  launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, adapterPackage: null, installable: true,
});
const BOTH = [runtime("claude-acp", "Claude Agent", "ready"), runtime("codex-acp", "Codex", "ready")];

type Calls = { command: string; args: Record<string, unknown> }[];

/** The fixture folder with `runtimes` on the computer, recording every command the page asks the app for. */
async function install(page: Page, runtimes: unknown[], options: Parameters<typeof installHarnessRuntime>[1] = {}) {
  await installHarnessRuntime(page, {
    ...options,
    sourceOverrides: {
      ".githooks/pre-push": readFileSync(path.join(FIXTURE, "pre-push"), "utf8"),
      ".github/workflows/checks.yml": readFileSync(path.join(FIXTURE, "checks.yml"), "utf8"),
      ".github/workflows/release.yml": "name: Release\non:\n  push:\n    tags: ['v*']\njobs:\n  build:\n    runs-on: macos-latest\n    steps:\n      - run: pnpm build\n",
      ...options.sourceOverrides,
    },
  });
  await page.addInitScript((detected) => {
    const host = window as unknown as {
      __calls: { command: string; args: Record<string, unknown> }[];
      __runtimes: unknown[];
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    };
    host.__calls = [];
    host.__runtimes = detected;
    const inner = host.__TAURI_INTERNALS__.invoke.bind(host.__TAURI_INTERNALS__);
    host.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
      if (command.startsWith("acp_")) host.__calls.push({ command, args });
      return command === "acp_detect_runtimes" ? Promise.resolve(host.__runtimes) : inner(command, args);
    };
  }, runtimes);
}

/**
 * Reads that start no session and say nothing to an agent: detection, and the setup plan, which asks
 * detection's question of one agent. The map's closed key panel reads Claude's plan for its setup card.
 */
const READS: ReadonlySet<string> = new Set(["acp_detect_runtimes", "acp_setup_plan"]);

/** Every command that would start an agent or say something to one. */
const agentCalls = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { __calls: Calls }).__calls)).filter(({ command }) => !READS.has(command));

const missed = (page: Page) => page.getByTestId("checks-missed");
const stage = (page: Page, id: string) => page.locator(`[role=tab][data-checks-stage="${id}"]`);

async function openAfterMerge(page: Page, locale = "ko") {
  await page.goto(`/${locale}/architecture/?view=checks`);
  await stage(page, "merged").click({ timeout: 30_000 });
  await expect(missed(page)).toBeVisible();
}

test.describe("harness checks, the request for what they missed", () => {
  test.use({ colorScheme: "dark" });

  test("starts the agent the button names on the press, and none before it", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const pages = Object.fromEntries(readdirSync(PAGES).map((name) => [`repeated-fixes/${name}`, readFileSync(path.join(PAGES, name), "utf8")]));
    await install(page, BOTH, { vaultOverrides: pages });
    // The person's own default, and the second tool on the computer: the first one must not take it.
    await page.addInitScript(() =>
      localStorage.setItem("ontology-atlas:agent-defaults:v1", JSON.stringify({ conversation: { runtime: "codex-acp", model: "automatic" }, automations: { runtime: "automatic" } })),
    );
    await mountHarnessVault(page);
    await openAfterMerge(page);
    const button = page.getByTestId("checks-missed-send");
    await expect(button).toHaveText("다시 찾아보기");
    await expect(missed(page)).toContainText("Codex");
    await expect(missed(page)).not.toContainText("Claude");

    await test.step("the path, then the button, the request and the rows, by keyboard alone", async () => {
      await stage(page, "merged").focus();
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("checks-missed-show")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.locator("[role=tabpanel] [data-option-key]").first()).toBeFocused();
    });

    await page.getByTestId("checks-missed-show").press("Enter");
    const request = page.getByTestId("checks-missed-request");
    await expect(request).toContainText(`${HARNESS_VAULT_ROOT}/repeated-fixes`);
    await expect(request).toContainText(HARNESS_SOURCE_ROOT);
    await expect(request).toContainText("2026-11-19부터");
    await expect(request).toContainText('found_by: "Codex"');
    expect(await agentCalls(page), "opening, selecting and reading the request starts no agent").toEqual([]);

    await page.reload();
    await openAfterMerge(page);
    expect(await agentCalls(page), "a reload starts none either").toEqual([]);

    await button.press("Enter");
    const panel = page.getByTestId("acp-chat-panel");
    await expect(panel).toHaveAttribute("aria-label", /Codex/, { timeout: 30_000 });
    await expect.poll(async () => (await agentCalls(page)).map(({ args }) => args.runtimeId).filter(Boolean)).not.toEqual([]);
    const reached = new Set((await agentCalls(page)).map(({ args }) => args.runtimeId).filter(Boolean));
    expect([...reached], "no other agent is started").toEqual(["codex-acp"]);
  });

  test("names the agent that is left when the named one is gone, and sends nothing to it", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    await install(page, BOTH);
    await mountHarnessVault(page);
    await openAfterMerge(page);
    await expect(missed(page)).toContainText("Claude Agent");
    /* Detection is remembered for a minute; a later look finds the first tool signed out. */
    await page.clock.install();
    await page.clock.fastForward(61_000);
    await page.evaluate(() => {
      const host = window as unknown as { __runtimes: { id: string; state: string }[] };
      host.__runtimes = host.__runtimes.map((row) => (row.id === "claude-acp" ? { ...row, state: "login-needed" } : row));
    });
    await page.getByTestId("checks-missed-send").click();
    await expect(missed(page)).toContainText("Codex");
    await expect(missed(page)).toBeVisible();
    expect(await agentCalls(page)).toEqual([]);
  });

  for (const locale of ["ko", "en"] as const) {
    for (const [state, runtimes] of [["ready", BOTH], ["no-agent", []]] as const) {
      test(`${state} fits at 1040, 1512 and 1920 in ${locale}`, async ({ page }) => {
        await install(page, [...runtimes]);
        await mountHarnessVault(page);
        for (const [width, height] of [[1040, 720], [1512, 900], [1920, 1080]] as const) {
          await page.setViewportSize({ width, height });
          await openAfterMerge(page, locale);
          await expect(page.getByTestId("checks-missed-send")).toHaveCount(state === "ready" ? 1 : 0);
          await expect(page.getByTestId("checks-missed-connect")).toHaveCount(state === "ready" ? 0 : 1);
          await waitForAnimationsDone(page.locator("body"));
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${locale}-${state}-${width}.png` });
          if (state === "ready") {
            await page.getByTestId("checks-missed-show").click();
            await waitForAnimationsDone(page.locator("body"));
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/${locale}-request-${width}.png` });
          }
          const cut = await missed(page).evaluate((node) =>
            [node, ...node.querySelectorAll("*")]
              .filter((each) => each.scrollWidth > each.clientWidth + 1 && getComputedStyle(each).display !== "inline")
              .map((each) => each.textContent),
          );
          expect(cut, `${state} ${width}`).toEqual([]);
        }
      });
    }
  }
});
