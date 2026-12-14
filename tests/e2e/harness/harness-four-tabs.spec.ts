import { expect, test, type Page } from "@playwright/test";

import type { HarnessImproveState } from "../../../src/shared/lib/harness-improve/tauri-harness-improve";
import { installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

/**
 * **Harness in four tabs: Improve, Context, Guardrails, Checks, on one page scroll.**
 *
 * `docs/specs/2026-12-11-harness-four-tabs.md`, criteria 2, 3, 4, 5(c), 6 and 7, on the harness
 * fixture repository with Improve's bridge answered by a fixed state.
 */

const NOW = Date.UTC(2026, 11, 11, 9);
const SHOTS = process.env.HARNESS_SHOTS;

function improveState(overrides: Partial<HarnessImproveState> = {}): HarnessImproveState {
  return {
    status: { kind: "checked", done: 0, total: 0, checkedAtMs: NOW - 3_600_000 },
    noticeShown: true,
    managed: false,
    proposals: [],
    moreCount: 0,
    badgeCount: 0,
    notices: [],
    weekly: { rows: [], startingSessions: null, weekSessions: [], thisWeekEarly: false },
    kept: [],
    loadedBytes: 11_480,
    load: { indexBytes: 2_310, indexLines: 24, instructionBytes: 9_170, codexBytes: null },
    changeBytes: null,
    deltaBytes: null,
    read: {
      sessions: 42,
      subagents: 17,
      waitingSessions: 0,
      waitingSubagents: 0,
      skippedLongCommands: 0,
      fromAtMs: NOW - 28 * 86_400_000,
      toAtMs: NOW - 3_600_000,
      folders: ["~/.claude/projects/-Users-probe-storefront"],
      notes: 6,
      memoryPath: null,
      enabled: true,
      retention: "d120",
      interval: "h6",
      dismissed: [],
    },
    memoryFolders: [],
    partial: [],
    ...overrides,
  };
}

/** Answers Improve's reads with `state`; `badgeCount` stands in for that many waiting proposals. */
async function installImprove(page: Page, state: HarnessImproveState): Promise<void> {
  await page.addInitScript((initial: HarnessImproveState) => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    internals.invoke = (command, args = {}) => {
      if (!command.startsWith("harness_improve_")) return inner(command, args);
      if (command === "harness_improve_state") return Promise.resolve(structuredClone(initial));
      return Promise.resolve(null);
    };
  }, state);
}

/** Answers the source repository as missing until `window.__scanFails` is set to false; installed after the runtime. */
async function installFailingScan(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
    const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
    const inner = internals.invoke.bind(internals);
    (window as unknown as { __scanFails: boolean }).__scanFails = true;
    internals.invoke = (command, args = {}) => {
      if ((window as unknown as { __scanFails: boolean }).__scanFails) {
        if (command === "harness_source_path_exists") return Promise.resolve(false);
        if (command === "list_harness_source_directory") return Promise.reject("harness-path-missing");
      }
      return inner(command, args);
    };
  });
}

async function open(page: Page, state: HarnessImproveState, address = "/ko/architecture/", { failScan = false } = {}) {
  await installHarnessRuntime(page);
  await installImprove(page, state);
  if (failScan) await installFailingScan(page);
  await mountHarnessVault(page);
  await page.goto(address);
  await expect(page.getByTestId("harness-views")).toBeVisible({ timeout: 30_000 });
}

const tab = (page: Page, id: string) => page.locator(`#harness-tab-${id}`);
const section = (page: Page, id: string) => page.locator(`[data-testid="harness-section"][data-harness-section="${id}"]`);

/** Every element under the page scroller that scrolls on its own: overflow auto or scroll, and content past its box. */
async function innerScrollers(page: Page): Promise<string[]> {
  return page.getByTestId("harness-scroll").evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("*")]
      .filter((node) => {
        const style = getComputedStyle(node);
        const scrollsY = /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
        const scrollsX = /auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1;
        return scrollsY || scrollsX;
      })
      .map((node) => `${node.tagName.toLowerCase()}.${node.className.toString().slice(0, 80)}`),
  );
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await waitForAnimationsDone(page.locator("body"));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.describe("harness four tabs", () => {
  test.use({ colorScheme: "dark" });

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
  });

  test("arrives on Improve and scrolls each section tab as one page at 1512 and 1040", async ({ page }) => {
    await open(page, improveState({ badgeCount: 2 }));
    await expect(tab(page, "improve")).toHaveAttribute("aria-selected", "true");
    // Arrival names no view: only a pressed tab writes one.
    expect(new URL(page.url()).searchParams.has("view")).toBe(false);
    await shot(page, "improve-1512");
    for (const width of [1512, 1040]) {
      await page.setViewportSize({ width, height: 948 });
      for (const id of ["context", "guardrails", "checks"]) {
        await tab(page, id).click();
        await expect(section(page, id)).toBeVisible({ timeout: 30_000 });
        expect(new URL(page.url()).searchParams.get("view")).toBe(id);
        await shot(page, `${id}-${width}`);
        expect(await innerScrollers(page), `${id} at ${width}`).toEqual([]);
        const scroller = page.getByTestId("harness-scroll");
        await scroller.evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
        // Checks' stage rows open a dialog, so they are buttons, not options; every row carries its key.
        await expect(section(page, id).locator(id === "checks" ? "[data-option-key]" : "[role=option]").last()).toBeInViewport();
      }
    }
    await tab(page, "improve").click();
    await expect(page.getByTestId("harness-improve")).toHaveAttribute("data-load", "ready");
    expect(await innerScrollers(page), "improve at 1040").toEqual([]);
    await shot(page, "improve-1040");
  });

  test("retired addresses land on Context, an empty check arrives on Context, and arrow keys move between tabs", async ({ page }) => {
    await open(page, improveState({ badgeCount: 1 }), "/ko/architecture/?view=overview&guides=off");
    await expect(tab(page, "context")).toHaveAttribute("aria-selected", "true");
    expect(new URL(page.url()).search).toBe("?view=context&guides=off");
    for (const address of ["?view=guides", "?view=architecture", "?role=views", "?stage=plan"]) {
      await page.goto(`/ko/architecture/${address}`);
      await expect(tab(page, "context")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    }

    await page.goto("/ko/architecture/");
    await expect(tab(page, "improve")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await tab(page, "improve").focus();
    /* One `TabBar` instance: a second one unmounted the focused tab and focus fell to `<body>`. */
    for (const [key, id] of [["ArrowRight", "context"], ["End", "checks"], ["ArrowLeft", "guardrails"], ["Home", "improve"], ["ArrowLeft", "checks"]] as const) {
      await page.keyboard.press(key);
      await expect(tab(page, id), `after ${key}`).toBeFocused();
      await expect(tab(page, id)).toHaveAttribute("aria-selected", "true");
      expect(new URL(page.url()).searchParams.get("view")).toBe(id);
    }
  });

  test("a check that read nothing sends the plain address to Context", async ({ page }) => {
    const nothing = improveState();
    nothing.read = { ...nothing.read, sessions: 0, subagents: 0, notes: 0 };
    await open(page, nothing);
    await expect(tab(page, "context")).toHaveAttribute("aria-selected", "true");
    await expect(tab(page, "improve")).toBeVisible();
  });

  for (const count of [0, 1, 3]) {
    test(`the Improve tab counts ${count} as the rail does`, async ({ page }) => {
      await open(page, improveState({ badgeCount: count }));
      await expect(tab(page, "improve")).toHaveText(count > 0 ? `개선${count}` : "개선");
      const badge = page.getByTestId("app-nav-rail").locator('a[href*="/architecture"]');
      if (count > 0) await expect(badge).toContainText(String(count));
      else await expect(badge).not.toContainText(/\d/);
    });
  }

  test("the section tabs count only problems, recounted for one tool, and Improve trades the chip for Auto check", async ({ page }) => {
    await open(page, improveState({ badgeCount: 3 }));
    await expect(page.getByTestId("harness-tool-chip")).toHaveCount(0);
    await expect(page.getByTestId("harness-improve-interval")).toBeVisible();

    await tab(page, "context").click();
    // An inventory total is not a thing to act on: Context has no problem, so its tab carries no count.
    await expect(tab(page, "context")).toHaveText("컨텍스트");
    await expect(tab(page, "guardrails")).toHaveAttribute("aria-label", "가드레일, 고칠 것 1개");
    await expect(tab(page, "guardrails").locator("[data-tab-warning]")).toBeVisible();
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    await page.getByRole("option", { name: "Codex", exact: true }).click();
    await expect(tab(page, "guardrails")).toHaveText("가드레일");
    // Checks counts nothing on its tab: its stages carry their own counts.
    await expect(tab(page, "checks")).toHaveText("검증");
    // The missing hook is Claude Code's: under Codex the dot goes with it.
    await expect(page.locator("[data-tab-warning]")).toHaveCount(0);
    await shot(page, "context-codex-1512");

    await tab(page, "improve").click();
    await expect(page.getByTestId("harness-tool-chip")).toHaveCount(0);
    await tab(page, "context").click();
    await expect(tab(page, "guardrails")).toHaveText("가드레일");
  });

  test("Context selects the largest file without moving the page, and the keyboard reaches it where it stands", async ({ page }) => {
    await open(page, improveState(), "/ko/architecture/?view=context");
    const selected = section(page, "context").locator('[role=option][aria-selected="true"]');
    await expect(selected).toHaveAttribute("data-harness-item", "file:.codex/hooks.json", { timeout: 30_000 });
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", "file:.codex/hooks.json");
    expect(await page.getByTestId("harness-scroll").evaluate((node) => node.scrollTop), "arrival scrolled the page").toBe(0);
    // The list's one tab stop is the selected row, so Tab lands on it and the browser brings it into view.
    await expect(section(page, "context").locator('[role=option][tabindex="0"]')).toHaveAttribute("data-harness-item", "file:.codex/hooks.json");
    await page.setViewportSize({ width: 1512, height: 600 });
    await selected.focus();
    await expect(selected).toBeInViewport({ ratio: 1 });
  });

  test("a tool with nothing on a tab says so and offers every tool", async ({ page }) => {
    await open(page, improveState(), "/ko/architecture/?view=guardrails");
    await expect(section(page, "guardrails")).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    /* The menu's options; the table's rows are options too, but buttons. */
    const options = page.locator("li[role=option]");
    const names = (await options.allTextContents()).filter((name) => !/전체|Claude Code|Codex/.test(name));
    test.skip(names.length === 0, "the fixture has no tool without a guardrail");
    await options.filter({ hasText: names[0]! }).click();
    await expect(page.getByTestId("harness-none-for-tool")).toBeVisible();
    await shot(page, "guardrails-none-for-tool-1512");
    await page.getByTestId("harness-none-for-tool").getByRole("button").click();
    await expect(section(page, "guardrails").locator("[role=option]").first()).toBeVisible();
  });

  test("before the first check the notice sits in the page flow and keeps the title and the right column in view", async ({ page }) => {
    await open(
      page,
      improveState({ status: { kind: "never", done: 0, total: 0, checkedAtMs: null }, noticeShown: false }),
      "/ko/architecture/?view=context",
    );
    await expect(section(page, "context")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("harness-improve-notice")).toBeVisible();
    await waitForAnimationsDone(page.locator("body"));
    // The line is one line, and its link opens Improve.
    expect(await page.getByTestId("harness-improve-notice").evaluate((note) => note.getBoundingClientRect().height)).toBeLessThan(40);
    await expect(section(page, "context").getByRole("heading", { level: 2 }).first()).toBeInViewport({ ratio: 1 });
    await expect(page.locator("#harness-item-detail-title")).toBeInViewport({ ratio: 1 });
    await shot(page, "context-notice-1512");
    await page.getByTestId("harness-improve-notice-open").click();
    await expect(tab(page, "improve")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("harness-improve-notice")).toHaveCount(1);
  });

  test("an excerpt shows at most 8 lines, and Show all opens the whole text and returns focus", async ({ page }) => {
    await open(page, improveState(), "/ko/architecture/?view=guardrails");
    const detail = page.getByTestId("harness-detail-pane");
    await expect(detail.getByTestId("harness-config-preview")).toBeVisible({ timeout: 30_000 });
    await expect(detail.locator("[data-harness-config-line]")).toHaveCount(8);
    await expect(detail.locator("[data-harness-config-hit]")).toContainText(".claude/hooks/block-npm-publish.sh");
    const showAll = detail.getByTestId("harness-show-all");
    await showAll.click();
    const dialog = page.getByTestId("harness-show-all-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("[data-harness-config-line]")).toHaveCount(29);
    await shot(page, "guardrails-show-all-1512");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(showAll).toBeFocused();

    await page.getByTestId("harness-problem-show").first().click();
    await expect(detail.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
  });

  test("a failed scan shows retry with no counts, Improve stays, and a retry brings the counts back on the same tab", async ({ page }) => {
    await open(page, improveState({ badgeCount: 2 }), "/ko/architecture/?view=checks", { failScan: true });
    await expect(page.getByTestId("harness-failed-stage")).toBeVisible({ timeout: 30_000 });
    await expect(tab(page, "checks")).toHaveText("검증");
    await expect(tab(page, "improve")).toHaveAttribute("aria-label", "개선, 검토할 제안 2개");
    await expect(tab(page, "improve").locator('[data-tone="accent"]')).toHaveText("2");
    await shot(page, "checks-failed-1512");

    await page.evaluate(() => {
      (window as unknown as { __scanFails: boolean }).__scanFails = false;
    });
    await page.getByTestId("harness-retry").click();
    await expect(section(page, "checks")).toBeVisible({ timeout: 30_000 });
    await expect(tab(page, "checks")).toHaveAttribute("aria-selected", "true");
    await expect(tab(page, "guardrails")).toHaveAttribute("aria-label", "가드레일, 고칠 것 1개");
  });
});
