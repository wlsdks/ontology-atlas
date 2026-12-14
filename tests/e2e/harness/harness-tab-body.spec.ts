import { expect, test, type Page } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";
import { waitForAnimationsDone } from "../settle";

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

  test("a detail taller than the window scrolls with the page until its bottom shows, and its title stays in view", async ({ page }) => {
    // 440px tall: the last row's detail is taller than the room, as a file preview is on a real repository.
    await page.setViewportSize({ width: 1512, height: 440 });
    await open(page, "context");
    const pane = page.getByTestId("harness-detail-pane");
    await scroller(page).evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    const last = section(page, "context").locator("[role=option]").last();
    await last.click();
    await expect(last).toHaveAttribute("aria-selected", "true");
    await expect(pane).toHaveAttribute("data-overflows", "");
    await waitForAnimationsDone(page.locator("body"));
    await expect(page.locator("#harness-item-detail-title")).toBeInViewport();
    // The column's bottom sits inside the window: what the title names is in view below it.
    const { bottom, viewport } = await pane.evaluate((node) => ({ bottom: node.getBoundingClientRect().bottom, viewport: window.innerHeight }));
    expect(bottom).toBeLessThanOrEqual(viewport);
    await shot(page, "context-tall-detail-1512x440");

    // A column that fits sticks at the top, so the page's last row and its whole detail show together.
    await page.setViewportSize({ width: 1512, height: 948 });
    await expect(pane).not.toHaveAttribute("data-overflows", "");
    await scroller(page).evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
    await expect(last).toBeInViewport();
    await expect(page.locator("#harness-item-detail-title")).toBeInViewport({ ratio: 1 });
    expect(await pane.evaluate((node) => getComputedStyle(node).top)).toBe("0px");
    await shot(page, "context-bottom-selected-1512");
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

  test("hooks in this computer's settings are a quiet line that selects the first one, not a problem", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await open(page, "guardrails", { scopes: true });
    const line = page.getByTestId("harness-outside-hooks");
    // Guardrails lists the user file's PreToolUse hook; its Stop hook belongs to Checks.
    await expect(line).toContainText("내 컴퓨터 설정의 훅 1개도 이 저장소에서 실행돼요");
    await expect(page.getByTestId("harness-outside-show")).toHaveText("내 컴퓨터 훅 보기");
    await expect(page.getByTestId("harness-problems")).not.toContainText("훅 1개");
    await expect(page.locator("#harness-tab-guardrails")).not.toHaveAttribute("aria-label", /고칠 것 2개/);
    await shot(page, "guardrails-1512");
    await page.getByTestId("harness-outside-show").click();
    const detail = page.getByTestId("scope-hook-detail");
    await expect(detail.locator("[data-scope-source]")).toHaveText("Claude Code · 내 컴퓨터 설정");
    await expect(detail).toContainText("~/.claude/hooks/agent-status.sh");
    await expect(
      section(page, "guardrails").locator('[data-scope-section="user"] [role=option][aria-selected="true"]'),
    ).toContainText("agent-status.sh");
  });

  test("Guardrails draws one row per guard with a gap where one tool lacks it, and each tab title carries one (i)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, "guardrails", { scopes: true });
    const repository = section(page, "guardrails").locator('[data-scope-section="project"]');
    const secretRead = repository.locator("[role=option]", { hasText: "block-secret-read.sh" });
    await expect(secretRead).toHaveAttribute("data-scope-tools", "codex");
    await expect(secretRead.locator('[data-tool-absent][data-tool="claude-code"]')).toHaveCount(1);
    await expect(repository.locator("[role=option]", { hasText: "block-npm-publish.sh" })).toHaveAttribute("data-scope-tools", "claude-code codex");
    await expect(section(page, "guardrails").locator("[data-scope-explain]").first()).toBeVisible();
    for (const view of ["guardrails", "context"]) {
      if (view === "context") await page.locator("#harness-tab-context").click();
      await expect(section(page, view).locator("h2").first().getByRole("button")).toHaveCount(1);
    }
    await expect(page.getByTestId("harness-session-sizes")).toContainText("세션을 시작할 때 읽는 양");
  });

  test("captures Context and Guardrails at 1440 and 1040, in Korean and English", async ({ page }) => {
    test.skip(!SHOTS, "captures only when HARNESS_SHOTS names a folder");
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, "context", { scopes: true });
    for (const locale of ["ko", "en"] as const) {
      for (const view of ["context", "guardrails"]) {
        await page.goto(`/${locale}/architecture/?view=${view}`);
        await expect(section(page, view)).toBeVisible({ timeout: 30_000 });
        for (const width of [1440, 1040]) {
          await page.setViewportSize({ width, height: 900 });
          await shot(page, `${view}-${locale}-${width}`);
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator("#harness-tab-context").click();
      await section(page, "context").locator('[data-option-key^="skill:"]').first().click();
      await shot(page, `context-skill-${locale}-1440`);
      await page.goto(`/${locale}/architecture/?view=guardrails`);
      await section(page, "guardrails").locator("[role=option]", { hasText: "block-secret-read.sh" }).click();
      await shot(page, `guardrails-gap-${locale}-1440`);
    }
  });

  test("Settings › Privacy names a small history in kB and the Improve tab by its name", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await open(page, "context");
    await page.locator('[data-testid="app-settings-trigger"]:visible').click();
    await page.getByTestId("app-settings-nav-privacy").click();
    const history = page.getByTestId("app-settings-harness-history");
    await expect(history).toContainText("저장소 1개에 68kB");
    await expect(page.getByTestId("app-settings-harness-switch-row")).toContainText("개선 탭에서");
    await history.scrollIntoViewIfNeeded();
    await shot(page, "settings-privacy-1512");
  });
});
