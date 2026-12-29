import { expect, test, type Page } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { installAgentTalks } from "../agent-talks";
import { HARNESS_SOURCE_ROOT, HARNESS_VAULT_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/**
 * Harness › Checks › After merge offers one request: find what the checks missed. Nothing is sent
 * before the press, and the press starts the agent the button names and no other. That the sent text is
 * the one shown is `MissedPress.test.tsx`'s. Once there are pages, their kinds are listed, and the one
 * chosen has a press that looks for it in today's code.
 */

const FIXTURE = path.join(import.meta.dirname, "fixtures/checks-path");
const PAGES = path.join(import.meta.dirname, "../../fixtures/repeated-fixes");
const SHOTS = process.env.MISSED_SHOTS;
/** What the checks missed: two kinds, and the overview that orders them. */
const LOOKED = Object.fromEntries(readdirSync(PAGES).map((name) => [`repeated-fixes/${name}`, readFileSync(path.join(PAGES, name), "utf8")]));

const runtime = (id: string, label: string, state: string) => ({
  id, label, state, verified: true, icon: null, brandInk: null, description: "", website: null, license: null,
  cliPath: "/fixture/cli", installable: true,
});
const BOTH = [runtime("claude-acp", "Claude Code", "ready"), runtime("codex-acp", "Codex", "ready")];

/** The fixture folder with `runtimes` on the computer; answers with the agents the page opens. */
async function install(page: Page, runtimes: typeof BOTH, options: Parameters<typeof installHarnessRuntime>[1] = {}) {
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
      __runtimes: { id: string; state: string }[];
      __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    };
    host.__runtimes = detected;
    const inner = host.__TAURI_INTERNALS__.invoke.bind(host.__TAURI_INTERNALS__);
    host.__TAURI_INTERNALS__.invoke = (command, args = {}) => {
      if (command === "acp_detect_runtimes") return Promise.resolve(host.__runtimes);
      if (command !== "agent_sign_in") return inner(command, args);
      const found = host.__runtimes.find(({ id }) => id === `${String(args.tool)}-acp`);
      return Promise.resolve(found
        ? { is: "program", path: null, version: null, signIn: { is: found.state === "ready" ? "signedIn" : "signedOut", address: null }, before: null, sameAs: null }
        : { is: "noProgram" });
    };
  }, runtimes);
  return installAgentTalks(page);
}

const missed = (page: Page) => page.getByTestId("checks-missed");
const stage = (page: Page, id: string) => page.locator(`[role=tab][data-checks-stage="${id}"]`);

/** How far an open row's surface stands past its column, inside what the stage clips. */
const ROW_REACH_PX = 12;

async function openAfterMerge(page: Page, locale = "ko") {
  await page.goto(`/${locale}/architecture/?view=checks`);
  await stage(page, "merged").click({ timeout: 30_000 });
  await expect(missed(page)).toBeVisible();
}

test.describe("harness checks, the request for what they missed", () => {
  test.use({ colorScheme: "dark" });

  test("starts the agent the button names on the press, and none before it", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const agents = await install(page, BOTH, { vaultOverrides: LOOKED });
    // The person's own default, and the second tool on the computer: the first one must not take it.
    await page.addInitScript(() =>
      localStorage.setItem("ontology-atlas:agent-defaults:v1", JSON.stringify({ conversation: { runtime: "codex-acp", model: "automatic" }, automations: { runtime: "automatic" } })),
    );
    await mountHarnessVault(page);
    await openAfterMerge(page);
    const button = page.getByTestId("checks-missed-send");
    const again = page.getByTestId("checks-missed-again");
    await expect(button).toBeHidden();

    await test.step("the path, the rows, then the folded request, by keyboard alone", async () => {
      await stage(page, "merged").focus();
      await page.keyboard.press("Tab");
      await expect(page.locator("[role=tabpanel] [data-option-key]").first()).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(again).toBeFocused();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(button).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId("checks-missed-show")).toBeFocused();
    });

    await page.getByTestId("checks-missed-show").press("Enter");
    const request = page.getByTestId("checks-missed-request");
    await expect(request).toContainText(`${HARNESS_VAULT_ROOT}/repeated-fixes`);
    await expect(request).toContainText(HARNESS_SOURCE_ROOT);
    await expect(request).toContainText("2026-11-19부터");
    await expect(request).toContainText('found_by: "Codex"');
    expect(agents.calls, "opening, selecting and reading the request starts no agent").toEqual([]);

    await page.reload();
    await openAfterMerge(page);
    expect(agents.calls, "a reload starts none either").toEqual([]);

    await again.click();
    await button.press("Enter");
    const panel = page.getByTestId("agent-talk-panel");
    await expect(panel).toHaveAttribute("aria-label", /Codex/, { timeout: 30_000 });
    await expect.poll(() => agents.asked, "the request goes out").toHaveLength(1);
    expect(agents.talks.map(({ opening }) => opening.program), "no other agent is started").toEqual(["codex"]);
  });

  test("lists the kinds and asks the named agent about the one chosen, and nobody before the press", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const agents = await install(page, BOTH, { vaultOverrides: LOOKED });
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=checks");
    await expect(page.locator("[data-checks-missed-count]"), "the path says so before the stage is opened").toHaveText("놓친 문제 2가지", { timeout: 30_000 });
    await openAfterMerge(page);

    const rows = missed(page).locator("[data-option-key]");
    await expect(rows).toHaveText([/The same thing is counted differently.*3번 고침$/, /Controls overlap.*2번 고침$/]);
    const detail = missed(page).locator("[data-open]");
    await expect(detail, "no kind is open on arrival").toHaveCount(0);
    await rows.first().press("Enter");
    await expect(detail).toContainText("One folder of 99 notes showed as");
    await page.keyboard.press("ArrowDown");
    await expect(rows.last()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(detail).toHaveCount(1);
    await expect(detail).toContainText("When a panel was open, the window was narrow");
    await expect(detail).not.toContainText("One folder of 99 notes");

    await detail.getByTestId("checks-look-today-show").click();
    const request = await detail.getByTestId("checks-look-today-request").textContent();
    expect(request).toContain(`${HARNESS_VAULT_ROOT}/repeated-fixes/controls-collide-when-space-is-short.md`);
    expect(request).toContain(HARNESS_SOURCE_ROOT);
    expect(agents.calls, "choosing and reading the request starts no agent").toEqual([]);

    await detail.getByTestId("checks-look-today").click();
    await expect(page.getByTestId("agent-talk-panel")).toHaveAttribute("aria-label", /Claude Code/, { timeout: 30_000 });
    await expect.poll(() => agents.asked, "the request goes out once").toHaveLength(1);
    expect(JSON.stringify(agents.asked[0]), "about the kind chosen").toContain("controls-collide-when-space-is-short.md");
  });

  test("closes an open kind on Escape from its own press, with the focus back on its row", async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 720 });
    await install(page, BOTH, { vaultOverrides: LOOKED });
    await mountHarnessVault(page);
    await openAfterMerge(page);
    const row = missed(page).locator("[data-option-key]").last();
    await row.click();
    await page.getByTestId("checks-look-today").focus();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("checks-look-today")).toHaveCount(0);
  });

  test("names the agent that is left when the named one is gone, and sends nothing to it", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 900 });
    const agents = await install(page, BOTH);
    await mountHarnessVault(page);
    await openAfterMerge(page);
    await expect(missed(page)).toContainText("Claude Code");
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
    expect(agents.calls).toEqual([]);
  });

  for (const locale of ["ko", "en"] as const) {
    for (const [state, runtimes] of [["looked", BOTH], ["looked-no-agent", []]] as const) {
      test(`${state} fits at 1040, 1512 and 1920 in ${locale}`, async ({ page }) => {
        await install(page, [...runtimes], { vaultOverrides: LOOKED });
        await mountHarnessVault(page);
        for (const [width, height] of [[1040, 720], [1512, 900], [1920, 1080]] as const) {
          await page.setViewportSize({ width, height });
          await openAfterMerge(page, locale);
          await missed(page).locator("[data-option-key]").first().click();
          await expect(page.getByTestId(state === "looked" ? "checks-look-today" : "checks-look-today-connect")).toBeVisible();
          await expect(page.getByTestId(state === "looked" ? "checks-look-today-connect" : "checks-look-today")).toHaveCount(0);
          await waitForAnimationsDone(page.locator("body"));
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${locale}-${state}-${width}.png` });
          for (const part of [missed(page), page.getByTestId("checks-path-band")]) {
            const cut = await part.evaluate((node, ROW_REACH_PX) =>
              [node, ...node.querySelectorAll("*")]
                .filter((each) => each.scrollWidth > each.clientWidth + ROW_REACH_PX && getComputedStyle(each).display !== "inline" && !each.classList.contains("sr-only"))
                .map((each) => each.textContent), ROW_REACH_PX);
            expect(cut, `${state} ${width}`).toEqual([]);
          }
        }
      });
    }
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
          const cut = await missed(page).evaluate((node, ROW_REACH_PX) =>
            [node, ...node.querySelectorAll("*")]
              .filter((each) => each.scrollWidth > each.clientWidth + ROW_REACH_PX && getComputedStyle(each).display !== "inline")
              .map((each) => each.textContent), ROW_REACH_PX);
          expect(cut, `${state} ${width}`).toEqual([]);
        }
      });
    }
  }
});
