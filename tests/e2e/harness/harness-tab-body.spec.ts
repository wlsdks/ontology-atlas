import { expect, test, type Locator, type Page } from "@playwright/test";
import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { AREA_INSET } from "../page-fit";
import { waitForAnimationsDone } from "../settle";
import { scrollListToEnd, innerScrollers } from "./harness-pane-scroll";
import type { HarnessImproveState } from "../../../src/shared/lib/harness-improve/tauri-harness-improve";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/**
 * **Harness as the installed app lays it out on a real repository.**
 *
 * Only what needs a real window: the right column stays reachable on a long page, the read-by
 * cell cuts no text, the tab row, rail count and notices hold their places, and the Checks path
 * keeps its wires and gaps. What each row says is proven by the component tests beside the code.
 */

const SHOTS = process.env.HARNESS_SHOTS;
const HOME = "/Users/probe";

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await waitForAnimationsDone(page.locator("body"));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

function scopeFile(id: string, tool: "claude-code" | "codex", scope: string, path: string, hooks: unknown[] = [], status = "read") {
  return {
    id,
    tool,
    scope,
    path,
    realPath: path,
    picked: false,
    status,
    failure: null,
    bytes: status === "read" ? 200 : null,
    modifiedMs: null,
    hooks,
    hooksTruncated: 0,
    unknownEvents: 0,
    disableAllHooks: null,
    allowManagedHooksOnly: null,
    permissionCounts: status === "read" ? { allow: 2, deny: 0, ask: 0 } : null,
  };
}

function scopeHook(event: string, command: string, matcher: string | null = null) {
  return { event, group: 0, handler: 0, matcher, kind: "command", command, timeoutSeconds: null, async: null };
}

/** The repository's settings, a Codex guard Claude Code lacks, plus two hooks in the person's own user settings. */
const SCOPES = {
  platform: "macos",
  repository: HARNESS_SOURCE_ROOT,
  files: [
    scopeFile("claude-project", "claude-code", "project", `${HARNESS_SOURCE_ROOT}/.claude/settings.json`, [
      scopeHook("PreToolUse", "bash .claude/hooks/block-npm-publish.sh", "Bash"),
    ]),
    scopeFile("codex-project", "codex", "project", `${HARNESS_SOURCE_ROOT}/.codex/hooks.json`, [
      scopeHook("PreToolUse", "bash .codex/hooks/block-npm-publish.sh", "Bash"),
      { ...scopeHook("PreToolUse", "bash .codex/hooks/block-secret-read.sh", "Bash"), handler: 1 },
    ]),
    scopeFile("claude-local", "claude-code", "local", `${HARNESS_SOURCE_ROOT}/.claude/settings.local.json`, [], "missing"),
    scopeFile("claude-user", "claude-code", "user", `${HOME}/.claude/settings.json`, [
      scopeHook("PreToolUse", "bash ~/.claude/hooks/agent-status.sh pre-tool", "Bash"),
      scopeHook("Stop", "bash ~/.claude/hooks/agent-status.sh stop"),
    ]),
    scopeFile("claude-managed", "claude-code", "managed", "/Library/Application Support/ClaudeCode/managed-settings.json", [], "missing"),
  ],
  inlineHooks: [],
  worktree: { linked: false, unusedLocalFile: null },
  localFileGit: { tracked: false, ignored: true },
};

/** Answers the scope read with `SCOPES` and the history settings with 68 kB in one repository; `pushTimes` is the record's text, or `missing`. */
async function installBridges(page: Page, { scopes = false, pushTimes = null as string | null } = {}) {
  await page.addInitScript(
    ({ scopes, withScopes }) => {
      type Internals = { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      const internals = (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      internals.invoke = (command, args = {}) => {
        if (withScopes && command === "read_harness_scopes") return Promise.resolve(scopes);
        if (command === "harness_improve_settings") {
          return Promise.resolve({ enabled: true, retention: "d120", interval: "h6", totalBytes: 68 * 1024, repoCount: 1, claudeCleanupDays: null });
        }
        return inner(command, args);
      };
    },
    {
      scopes: pushTimes === null ? SCOPES : { ...SCOPES, pushTimes: pushTimes === "missing" ? { status: "missing", path: null, failure: null, text: null } : { status: "read", path: `${HARNESS_SOURCE_ROOT}/.git/atlas-push-times.tsv`, failure: null, text: pushTimes } },
      withScopes: scopes || pushTimes !== null,
    },
  );
}

async function open(
  page: Page,
  view: string,
  options: { scopes?: boolean; sourceOverrides?: Record<string, string> } = {},
) {
  await installHarnessRuntime(page, { sourceOverrides: options.sourceOverrides });
  await installBridges(page, { scopes: options.scopes });
  await mountHarnessVault(page);
  await page.goto(`/ko/architecture/?view=${view}`);
  await expect(section(page, view)).toBeVisible({ timeout: 30_000 });
}

const section = (page: Page, id: string) => page.locator(`[data-testid="harness-section"][data-harness-section="${id}"]`);
const scroller = (page: Page) => page.getByTestId("harness-scroll");

async function openChecks(page: Page, sourceOverrides: Record<string, string>) {
  await installHarnessRuntime(page, { sourceOverrides });
  return sourceOverrides;
}

test.describe("harness tab body", () => {
  test.use({ colorScheme: "dark" });

  test("a detail taller than the window scrolls in the inspector's body, its title and actions stay in view", async ({ page }) => {
    // 440px tall: the last row's detail is taller than the room, as a file preview is on a real repository.
    await page.setViewportSize({ width: 1512, height: 440 });
    await open(page, "context");
    const pane = page.getByTestId("harness-detail-pane");
    await scrollListToEnd(page);
    const last = section(page, "context").locator("[role=option]").last();
    await last.click();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await waitForAnimationsDone(page.locator("body"));
    await expect(page.locator("#harness-item-detail-title")).toBeInViewport({ ratio: 1 });
    await expect(pane.locator("[data-inspector-foot]")).toBeInViewport({ ratio: 1 });
    // The inspector runs the full height under the toolbar and ends an area's inset over the page's foot.
    const footOf = (part: Locator) => part.evaluate((node) => node.getBoundingClientRect().bottom);
    expect(await footOf(pane)).toBe((await footOf(page.getByTestId("app-shell-body-slot"))) - AREA_INSET);
    await shot(page, "context-tall-detail-1512x440");

    // The list scrolls on its own: the last row shows with its detail beside it.
    await page.setViewportSize({ width: 1512, height: 948 });
    await scrollListToEnd(page);
    await expect(last).toBeInViewport();
    await expect(page.locator("#harness-item-detail-title")).toBeInViewport({ ratio: 1 });
    expect(await scroller(page).evaluate((node) => node.scrollTop), "the tab panel itself scrolled").toBe(0);
    await shot(page, "context-bottom-selected-1512");
  });

  test("at the smallest window the detail stands beside the list without a press", async ({ page }) => {
    await page.setViewportSize({ width: 1040, height: 720 });
    await open(page, "guardrails");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", /block-npm-publish\.sh$/);
    const list = (await page.getByTestId("harness-items").boundingBox())!;
    const detail = (await page.getByTestId("harness-detail-pane").boundingBox())!;
    expect(detail.x, "the detail should stand right of the list").toBeGreaterThanOrEqual(list.x + list.width - 1);
  });

  test("the read-by cell shows one mark per tool, each named, and cuts no text at 1512 and 1040", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await open(page, "context");
    for (const width of [1512, 1040]) {
      await page.setViewportSize({ width, height: 948 });
      /* A row's second cell, or a group line's when every row of the group has the same readers. */
      const cells = await section(page, "context").locator("[role=option], [data-harness-group-line]").evaluateAll((rows) =>
        rows.map((row) => {
          const cell = row.children[1] as HTMLElement;
          const marks = [...cell.querySelectorAll<HTMLElement>("[data-tool]")];
          return {
            overflows: cell.scrollWidth > cell.clientWidth + 1,
            marks: marks.map((mark) => ({ title: mark.title, name: mark.textContent?.trim() ?? "" })),
            text: [...cell.querySelectorAll<HTMLElement>("span:not([aria-hidden]):not(.sr-only):not([data-tool])")]
              .filter((node) => node.children.length === 0)
              .map((node) => node.textContent ?? "")
              .join(""),
          };
        }),
      );
      expect(cells.filter((cell) => cell.overflows), `${width}: a read-by cell overflows`).toEqual([]);
      const marks = cells.flatMap((cell) => cell.marks);
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) expect(mark.title, `${width}: a mark without its name`).toBe(mark.name);
      expect(cells.filter((cell) => cell.text !== "").map((cell) => cell.text), `${width}: text in a read-by cell`).toEqual([]);
    }
  });

});

test.describe("the tab row and the rail", () => {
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
      const scanned = window as unknown as { __scanFails: boolean };
      scanned.__scanFails = true;
      Object.defineProperty(window, "__harnessRefused", {
        get: () => (scanned.__scanFails ? { "": "harness-path-missing" } : {}),
      });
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

    test("arrives on Improve and scrolls each section tab's list pane, and nothing else, at 1512 and 1040", async ({ page }) => {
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
          await scrollListToEnd(page);
          // Checks' rows are buttons that open in place, not options; every row carries its key.
          await expect(section(page, id).locator(id === "checks" ? "[data-option-key]" : "[role=option]").last()).toBeInViewport();
        }
      }
      await tab(page, "improve").click();
      await expect(page.getByTestId("harness-improve")).toHaveAttribute("data-load", "ready");
      expect(await innerScrollers(page), "improve at 1040").toEqual([]);
      await shot(page, "improve-1040");
    });

    for (const count of [0, 3]) {
      test(`the Improve tab counts ${count} as the Needs you tile does`, async ({ page }) => {
        await open(page, improveState({ badgeCount: count }));
        await expect(tab(page, "improve")).toHaveText(count > 0 ? `개선 ${count}` : "개선");
        // The Needs you tile carries Improve's proposals; Harness's own tile shows no count.
        const needsInput = page.getByTestId("app-nav-rail-item-forYou");
        if (count > 0) await expect(needsInput).toContainText(String(count));
        else await expect(needsInput).not.toContainText(/\d/);
        await expect(page.getByTestId("app-nav-rail-item-architecture")).not.toContainText(/\d/);
      });
    }

    test("the section tabs count only problems, recounted for one tool, and Improve trades the chip for Auto check", async ({ page }) => {
      await open(page, improveState({ badgeCount: 3 }));
      await expect(page.getByTestId("harness-tool-chip")).toHaveCount(0);
      await expect(page.getByTestId("harness-improve-interval")).toBeVisible();

      await tab(page, "context").click();
      // An inventory total is not a thing to act on: Context has no problem, so its tab carries no count.
      await expect(tab(page, "context")).toHaveText("컨텍스트");
      await expect(tab(page, "guardrails")).toHaveAttribute("aria-label", "가드레일 1, 고칠 것");
      await expect(tab(page, "guardrails").locator("[data-tab-warning]")).toBeVisible();
      await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
      await page.getByRole("option", { name: "Codex", exact: true }).click();
      await expect(tab(page, "guardrails")).toHaveText("가드레일");
      // Checks counts nothing on its tab: its stages carry their own counts.
      await expect(tab(page, "checks")).toHaveText("훅·CI");
      // The missing hook is Claude Code's: under Codex the dot goes with it.
      await expect(page.locator("[data-tab-warning]")).toHaveCount(0);
      await shot(page, "context-codex-1512");

      await tab(page, "improve").click();
      await expect(page.getByTestId("harness-tool-chip")).toHaveCount(0);
      await tab(page, "context").click();
      await expect(tab(page, "guardrails")).toHaveText("가드레일");
    });

    test("Context selects its first group's largest file without moving the page, and the keyboard reaches it where it stands", async ({ page }) => {
      await open(page, improveState(), "/ko/architecture/?view=context");
      const selected = section(page, "context").locator('[role=option][aria-selected="true"]');
      await expect(selected).toHaveAttribute("data-harness-item", "file:AGENTS.md", { timeout: 30_000 });
      await expect(page.getByTestId("harness-item-detail")).toHaveAttribute("data-harness-item", "file:AGENTS.md");
      expect(await page.getByTestId("harness-scroll").evaluate((node) => node.scrollTop), "arrival scrolled the page").toBe(0);
      // The list's one tab stop is the selected row, so Tab lands on it and the browser brings it into view.
      await expect(section(page, "context").locator('[role=option][tabindex="0"]')).toHaveAttribute("data-harness-item", "file:AGENTS.md");
      await page.setViewportSize({ width: 1512, height: 600 });
      await selected.focus();
      await expect(selected).toBeInViewport({ ratio: 1 });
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

  });
});

test.describe("the Checks path", () => {
  /**
   * **Harness › Checks as the path one change takes** (`docs/specs/2026-12-14-harness-checks-path.md`).
   *
   * The fixture repository gains a pre-push hook and a pull-request workflow; what a row says and
   * reads lives in `ChecksPathView.test.tsx`, so this keeps real layout only. `CHECKS_PATH_SHOTS=<dir>` also captures
   * every stage, and an open row, over this checkout's own hooks and workflows at 1440x900 and
   * 1040x720.
   */

  const FIXTURE = path.join(import.meta.dirname, "fixtures/checks-path");
  const ROOT = path.join(import.meta.dirname, "../../..");
  const SHOTS = process.env.CHECKS_PATH_SHOTS;
  const CHECKS_YML = ".github/workflows/checks.yml";

  const SOURCE = {
    ".githooks/pre-push": readFileSync(path.join(FIXTURE, "pre-push"), "utf8"),
    [CHECKS_YML]: readFileSync(path.join(FIXTURE, "checks.yml"), "utf8"),
  };

  /** The gap a row keeps between its cells (`CELL_GAP`, `gap-x-4`). */
  const CELL_GAP_PX = 16;

  /** A push of 24 s against a goal of 90, after one of 59: lanes that ran, one skipped, one that never passed. */
  const PUSH_TIMES = [
    "lane\ttypecheck\tpass\t31", "lane\tunit\tpass\t53", "lane\tunit\tpass\t4", "lane\tcrates\tpass\t36", "lane\tcrates\tpass\t31", "lane\tlint\tpass\t10", "push\t1797296400\tpass\t59\tfeat/a\t90",
    "lane\ttypecheck\tpass\t22", "lane\tlint\tpass\t7", "lane\tdocs\tpass\t2", "lane\tunit\tskip\t0\tproven", "lane\tcrates\tskip\t0", "lane\trust-fmt\tskip\t0", "lane\tscripts\tskip\t0", "push\t1797300000\tpass\t24\tfeat/a\t90",
  ].join("\n") + "\n";

  /** This repository's Git hooks, workflows, check programs and scripts, as Checks reads them. */
  function repositoryFiles(): Record<string, string> {
    const files: Record<string, string> = {};
    for (const name of readdirSync(path.join(ROOT, ".githooks"))) files[`.githooks/${name}`] = readFileSync(path.join(ROOT, ".githooks", name), "utf8");
    for (const name of readdirSync(path.join(ROOT, ".github/workflows")).filter((file) => /\.ya?ml$/.test(file))) {
      files[`.github/workflows/${name}`] = readFileSync(path.join(ROOT, ".github/workflows", name), "utf8");
    }
    files[".github/check-programs.yml"] = readFileSync(path.join(ROOT, ".github/check-programs.yml"), "utf8");
    files["package.json"] = readFileSync(path.join(ROOT, "package.json"), "utf8");
    return files;
  }

  const section = (page: Page) => page.locator('[data-testid="harness-section"][data-harness-section="checks"]');
  const stage = (page: Page, id: string) => page.locator(`[role=tab][data-checks-stage="${id}"]`);
  /** How far an open row's surface stands past its column, inside what the stage clips. */
  const ROW_REACH_PX = 12;

  const rows = (page: Page) => section(page).locator("[role=tabpanel] [data-option-key]");

  /** Opens a row in place and waits for its facts. */
  async function openRow(page: Page, row: Locator) {
    await row.click();
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(section(page).locator('[aria-expanded="true"][data-option-key]'), "one row is open at a time").toHaveCount(1);
    await waitForAnimationsDone(page.locator("body"));
  }

  /** What an element that scrolls or spills sideways reads as, for a failure's message. */
  const sidewaysIn = (page: Page) =>
    section(page).evaluate((root, reach) =>
      [root, ...root.querySelectorAll("*")]
        // A truncated name clips on purpose; what may not happen is a box that scrolls or spills sideways.
        .filter((element) => ["auto", "scroll", "visible"].includes(getComputedStyle(element).overflowX) && !element.closest("[data-checks-stage-label], .sr-only"))
        .filter((element) => getComputedStyle(element).display !== "inline" && element.scrollWidth > element.clientWidth + reach)
        .map((element) => `${element.tagName.toLowerCase()}.${(element.getAttribute("class") ?? "").slice(0, 60)}`), ROW_REACH_PX);

  test.describe("harness checks path", () => {
    test.use({ colorScheme: "dark" });

    test("at 1040px the band's selection clears every wire and nothing on Checks scrolls sideways", async ({ page }) => {
      await page.setViewportSize({ width: 1040, height: 720 });
      await openChecks(page, SOURCE);
      await mountHarnessVault(page);
      await page.goto("/ko/architecture/?view=checks");
      await expect(section(page)).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("[data-checks-wire]"), "one wire per pair of neighbouring stages").toHaveCount(4);
      for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
        await stage(page, id).click();
        await waitForAnimationsDone(page.locator("body"));
        const overlaps = await page.evaluate(() => {
          const band = document.querySelector('[data-testid="checks-path-band"]')!;
          const box = band.querySelector("[data-selection-indicator]")!.getBoundingClientRect();
          return [...band.querySelectorAll("[data-checks-wire]")]
            .map((wire) => wire.getBoundingClientRect())
            .filter((wire) => wire.bottom > box.top && wire.top < box.bottom).length;
        });
        expect(overlaps, `${id}: wires the selection box crosses`).toBe(0);
        const bandBottom = await page.evaluate(() => {
          const band = document.querySelector('[data-testid="checks-path-band"]')!;
          return band.getBoundingClientRect().bottom - band.querySelector("[data-selection-indicator]")!.getBoundingClientRect().bottom;
        });
        expect(bandBottom, `${id}: the selection box touches the band's border`).toBeGreaterThanOrEqual(8);
        expect(await sidewaysIn(page), `${id}: elements wider than their box`).toEqual([]);
        const scroller = await page.getByTestId("harness-scroll").evaluate((node) => node.scrollWidth - node.clientWidth);
        expect(scroller, `${id}: the page scrolls sideways`).toBeLessThanOrEqual(0);
      }
      await stage(page, "pullRequest").click();
      await openRow(page, rows(page).first());
      expect(await sidewaysIn(page), "an open row is wider than its box").toEqual([]);
    });

    test("a row's name and what it runs keep a gap, and the band clips nothing, on every stage of this repository in both languages at 1200 and 1440", async ({ page }) => {
      await openChecks(page, repositoryFiles());
      await mountHarnessVault(page);
      for (const locale of ["ko", "en"]) {
        for (const [width, height] of [[1200, 760], [1440, 900]] as const) {
          await page.setViewportSize({ width, height });
          await page.goto(`/${locale}/architecture/?view=checks`);
          await expect(section(page)).toBeVisible({ timeout: 30_000 });
          for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
            await stage(page, id).click();
            await expect(section(page).locator(`[data-checks-stage="${id}"][aria-selected="true"]`)).toHaveCount(1);
            const touching = await section(page).locator("[role=tabpanel] [data-option-key]").evaluateAll((rows, minGap) =>
              rows.flatMap((row) => {
                const cells = [...row.children].filter((cell) => cell.getBoundingClientRect().width > 0);
                return cells.slice(1).flatMap((cell, index) => {
                  const before = cells[index]!.getBoundingClientRect();
                  const gap = cell.getBoundingClientRect().left - before.right;
                  return gap < minGap ? [`${row.getAttribute("data-option-key")}: ${Math.round(gap)}px`] : [];
                });
              }), CELL_GAP_PX);
            expect(touching, `${locale} ${width} ${id}: cells closer than ${CELL_GAP_PX}px`).toEqual([]);
            // The list pane scrolls; a child of it that clips its content must not shrink to the pane's height.
            const clipped = await page.getByTestId("checks-path-band").evaluate((band) => band.scrollHeight - band.clientHeight);
            expect(clipped, `${locale} ${width} ${id}: the band cuts its stages`).toBeLessThanOrEqual(0);
          }
        }
      }
    });

    test("how long and what runs stand side by side where there is room, and every bar ends short of its time", async ({ page }) => {
      await openChecks(page, SOURCE);
      await installBridges(page, { pushTimes: PUSH_TIMES });
      await mountHarnessVault(page);
      for (const [width, height] of [[1440, 900], [1040, 720]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto("/ko/architecture/?view=checks");
        await stage(page, "push").click({ timeout: 30_000 });
        const chart = page.getByTestId("checks-push-times-chart");
        await expect(chart).toBeVisible();
        await waitForAnimationsDone(page.locator("body"));
        const times = (await section(page).locator("[data-checks-group=pushTimes]").boundingBox())!;
        const commands = (await section(page).locator("[data-checks-group=commands]").boundingBox())!;
        if (width === 1440) {
          expect(commands.y).toBe(times.y);
          expect(commands.x).toBeGreaterThan(times.x + times.width);
        } else expect(commands.y).toBeGreaterThan(times.y + times.height);
        await expect(section(page).locator("[data-push-never]")).toContainText("rust-fmt, scripts");
        const drawn = await chart.evaluate((root) => {
          const goal = root.querySelector("[data-push-goal]")!.getBoundingClientRect();
          const lanes = [...root.querySelectorAll("[data-push-row]")];
          return {
            order: lanes.map((lane) => lane.firstElementChild!.textContent),
            pastValue: lanes.filter((lane) => [...lane.querySelectorAll("[data-push-bar], [data-push-passes]")].some((bar) => bar.getBoundingClientRect().right > lane.querySelector("[data-push-last]")!.getBoundingClientRect().left)).length,
            goalReachesLast: Math.abs(goal.bottom - lanes.at(-1)!.getBoundingClientRect().bottom) <= 1,
          };
        });
        expect(drawn).toEqual({ order: ["Push 전체", "typecheck", "lint", "docs", "unit", "crates"], pastValue: 0, goalReachesLast: true });
      }
    });

    test("the hook file's facts open beside its name, and one Escape puts them away", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openChecks(page, SOURCE);
      await mountHarnessVault(page);
      await page.goto("/ko/architecture/?view=checks");
      await stage(page, "push").click({ timeout: 30_000 });
      const file = page.getByTestId("checks-hook-file");
      await file.click();
      const facts = page.getByTestId("checks-hook-popover");
      await expect(facts.getByTestId("checks-copy-path")).toBeInViewport({ ratio: 1 });
      await file.press("Escape");
      await expect(facts).toHaveCount(0);
      await expect(file).toBeFocused();
    });

    test("captures every stage over this repository", async ({ page }) => {
      test.skip(!SHOTS, "captures only when CHECKS_PATH_SHOTS names a folder");
      await openChecks(page, repositoryFiles());
      await installBridges(page, { pushTimes: PUSH_TIMES });
      await mountHarnessVault(page);
      for (const locale of ["ko", "en"]) {
        for (const [width, height] of [[1440, 900], [1040, 1240]] as const) {
          await page.setViewportSize({ width, height });
          await page.goto(`/${locale}/architecture/?view=checks`);
          await expect(section(page)).toBeVisible({ timeout: 30_000 });
          for (const id of ["edit", "commit", "push", "pullRequest", "merged"]) {
            await stage(page, id).click();
            await waitForAnimationsDone(page.locator("body"));
            await page.screenshot({ path: `${SHOTS}/${locale}-${id}-${width}.png` });
            await openRow(page, rows(page).first());
            await page.screenshot({ path: `${SHOTS}/${locale}-${id}-open-${width}.png` });
          }
        }
      }
    });

    test("captures a Push stage with no push on record", async ({ page }) => {
      test.skip(!SHOTS, "captures only when CHECKS_PATH_SHOTS names a folder");
      await openChecks(page, repositoryFiles());
      await installBridges(page, { pushTimes: "missing" });
      await mountHarnessVault(page);
      for (const [width, height] of [[1440, 900], [1040, 1240]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto("/ko/architecture/?view=checks");
        await stage(page, "push").click({ timeout: 30_000 });
        await waitForAnimationsDone(page.locator("body"));
        await page.screenshot({ path: `${SHOTS}/ko-push-none-${width}.png` });
      }
    });
  });
});
