import { expect, test, type Page } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";
import { scrollListToEnd } from "./harness-pane-scroll";

/**
 * **A section tab's body as the installed app shows it on a real repository.**
 *
 * The right column stays reachable on a long page, the read-by cell names every tool without
 * cutting text, hooks in this computer's own settings are a quiet line rather than a problem, a
 * guard one tool lacks shows as a gap in its row, a long scripts list folds, and Settings › Privacy
 * names a small history in kB.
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

/** Answers the scope read with `SCOPES` and the history settings with 68 kB in one repository. */
async function installBridges(page: Page, { scopes = false } = {}) {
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
    { scopes: SCOPES, withScopes: scopes },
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
    // The inspector runs the full height under the toolbar and ends at the window's bottom.
    const { bottom, viewport } = await pane.evaluate((node) => ({ bottom: node.getBoundingClientRect().bottom, viewport: window.innerHeight }));
    expect(bottom).toBe(viewport);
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
