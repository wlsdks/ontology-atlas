import { expect, test, type Locator, type Page } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "./harness-tab-fixture";

/*
 * Where settings live: the popup that explains every agent settings scope: what each file is and what
 * the files read from every scope hold. Each Harness tab lists hooks from files outside the repository
 * under their own headings, and its quiet line counts the outside hooks that tab lists.
 */

const HOME = "/Users/probe";

function file(id: string, tool: "claude-code" | "codex", scope: string, path: string, hooks: unknown[] = [], status = "read") {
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

function hook(event: string, command: string, matcher: string | null = null, handler = 0) {
  return { event, group: 0, handler, matcher, kind: "command", command, timeoutSeconds: null, async: null };
}

const SCOPES_FIXTURE = {
  platform: "macos",
  repository: HARNESS_SOURCE_ROOT,
  files: [
    file("claude-project", "claude-code", "project", `${HARNESS_SOURCE_ROOT}/.claude/settings.json`, [
      hook("PreToolUse", "bash .claude/hooks/block-unsafe-git.sh", "Bash"),
    ]),
    file("claude-local", "claude-code", "local", `${HARNESS_SOURCE_ROOT}/.claude/settings.local.json`, [], "missing"),
    {
      ...file("claude-user", "claude-code", "user", `${HOME}/.claude/settings.json`, [
        hook("PreToolUse", "bash ~/.claude/hooks/agent-status.sh pre-tool", "Bash"),
        hook("Stop", "bash ~/.claude/hooks/agent-status.sh stop"),
      ]),
      hooksTruncated: 497,
      unknownEvents: 2,
    },
    file("claude-managed", "claude-code", "managed", "/Library/Application Support/ClaudeCode/managed-settings.json", [], "missing"),
    file("codex-project", "codex", "project", `${HARNESS_SOURCE_ROOT}/.codex/hooks.json`, [
      hook("PreToolUse", "bash .codex/hooks/block-unsafe-git.sh", "Bash"),
    ]),
    file("codex-user", "codex", "user", `${HOME}/.codex/hooks.json`, [hook("PreToolUse", "bash ~/.codex/hooks/agent-status.sh pre-tool", "Bash")]),
    file("codex-system", "codex", "system", "/etc/codex/hooks.json", [], "missing"),
  ],
  inlineHooks: [],
  worktree: { linked: false, unusedLocalFile: null },
  localFileGit: { tracked: false, ignored: true },
};

/** Answers the two scope commands on top of the Harness fixture's bridge. */
async function installScopeBridge(page: Page, scopes: unknown = SCOPES_FIXTURE) {
  await page.addInitScript(
    (scopes) => {
      const internals = (window as unknown as {
        __TAURI_INTERNALS__: { invoke(command: string, args?: Record<string, unknown>): Promise<unknown> };
      }).__TAURI_INTERNALS__;
      const inner = internals.invoke.bind(internals);
      internals.invoke = (command, args = {}) => {
        if (command === "read_harness_scopes") return Promise.resolve(scopes);
        if (command === "pick_harness_scope_file") {
          return Promise.resolve({
            outcome: "refused",
            reason: "in-repository",
            path: "/Users/probe/dotfiles/.claude/settings.json",
            repository: "/Users/probe/dotfiles",
          });
        }
        return inner(command, args);
      };
    },
    scopes,
  );
}

const section = (page: Page, id: string) => page.locator(`[data-testid="harness-section"][data-harness-section="${id}"]`);

/** The number the tab's outside line states. */
async function lineCount(tab: Locator): Promise<number> {
  const text = (await tab.getByTestId("harness-outside-hooks").textContent()) ?? "";
  return Number(/(\d+)개/.exec(text)?.[1] ?? Number.NaN);
}

/** What one scope tab above the tab's hook list counts. */
async function scopeTabCount(tab: Locator, scope: string): Promise<number> {
  return Number(await tab.locator(`[data-scope-tab="${scope}"] em`).textContent());
}

test.describe("Where settings live", () => {
  test("the app explains every scope from the keyboard, and Escape closes it", async ({ page }) => {
    await installHarnessRuntime(page);
    await installScopeBridge(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=overview");
    const open = page.getByTestId("where-settings-open");
    await expect(open).toBeVisible({ timeout: 60_000 });
    await open.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByTestId("where-settings");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Claude Code 설정이 있는 곳" })).toBeVisible();
    const stack = dialog.getByTestId("where-settings-stack");
    await expect(stack.getByRole("option")).toHaveText([/Managed/, /User/, /Project/, /Local/]);
    await expect(dialog.getByTestId("where-settings-detail")).toContainText(`${HARNESS_SOURCE_ROOT}/.claude/settings.json`);

    /* The kinds are a tab set: arrows move between them. */
    await dialog.getByRole("tab", { name: "훅" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("tab", { name: "권한 규칙" })).toHaveAttribute("aria-selected", "true");

    /* The stack is a listbox: arrows move the selected scope. */
    await stack.getByRole("option", { name: /Project/ }).focus();
    await page.keyboard.press("ArrowDown");
    await expect(stack.getByRole("option", { name: /Local/ })).toHaveAttribute("aria-selected", "true");
    await expect(dialog.getByTestId("where-settings-detail")).toHaveAttribute("data-where-row", "local");

    await dialog.getByTestId("where-settings-tool").getByText("Codex").click();
    await expect(dialog.getByRole("heading", { name: "Codex 설정이 있는 곳" })).toBeVisible();
    await expect(stack.getByRole("option")).toHaveText([/System/, /User/, /Project/]);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("a tab's outside line counts what its own User tab holds, and Show selects that hook", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await installHarnessRuntime(page);
    await installScopeBridge(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=guardrails");
    const guardrails = section(page, "guardrails");
    await expect(guardrails.getByTestId("scope-hook-list")).toBeVisible({ timeout: 60_000 });

    /* Guardrails lists the PreToolUse hooks only: Claude Code's and Codex's User file, not the Stop hook. */
    const line = guardrails.getByTestId("harness-outside-hooks");
    await expect(line).toContainText("내 컴퓨터 설정의 훅 2개도 이 저장소에서 실행돼요");
    expect(await lineCount(guardrails)).toBe(await scopeTabCount(guardrails, "User"));

    const show = line.getByRole("button", { name: "보기" });
    await show.focus();
    await page.keyboard.press("Enter");
    const detail = page.getByTestId("scope-hook-detail");
    await expect(detail).toHaveAttribute("data-scope-hook", "scope:claude-user:PreToolUse:0:0");
    await expect(guardrails.locator('[data-scope-tab="User"]')).toHaveAttribute("aria-current", "true");
    await expect(guardrails.locator('[role=option][data-scope-hook="scope:claude-user:PreToolUse:0:0"]')).toBeFocused();
    const excerpt = detail.getByTestId("scope-hook-excerpt");
    await expect(excerpt).toContainText('"matcher": "Bash"');
    await expect(excerpt).toContainText('"command": "bash ~/.claude/hooks/agent-status.sh pre-tool"');
    await expect(guardrails.locator('[data-scope-file-note="truncated"]').first()).toContainText("이 파일의 훅 499개 중 처음 2개만");
    await expect(guardrails.locator('[data-scope-file-note="unknown-events"]').first()).toContainText("도구 문서에 없는 이벤트 2개");

    /* Under one tool the line counts that tool's list alone. */
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    await page.getByRole("option", { name: "Codex", exact: true }).click();
    await expect(line).toContainText("훅 1개");
    expect(await lineCount(guardrails)).toBe(await scopeTabCount(guardrails, "User"));

    /* Checks lists the Stop hook, so its line counts that one. */
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    await page.getByRole("option", { name: "전체", exact: true }).click();
    await page.goto("/ko/architecture/?view=checks");
    const checks = section(page, "checks");
    await expect(checks.getByTestId("harness-outside-hooks")).toContainText("훅 1개", { timeout: 60_000 });
    expect(await lineCount(checks)).toBe(await scopeTabCount(checks, "User"));
  });

  test("a hook's detail opens the popup on its scope, which counts what each scope holds", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await installHarnessRuntime(page);
    await installScopeBridge(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=guardrails");
    const guardrails = section(page, "guardrails");
    await guardrails.locator('[data-scope-hook="scope:claude-user:PreToolUse:0:0"]').click({ timeout: 60_000 });
    const detail = page.getByTestId("scope-hook-detail");
    await expect(detail).toContainText("User");

    await detail.locator("[data-scope-explain-detail]").click();
    const dialog = page.getByTestId("where-settings");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("where-settings-detail")).toHaveAttribute("data-where-row", "user");
    await expect(dialog.getByTestId("where-settings-sum")).toContainText("3개");
    await expect(dialog.getByRole("tab", { name: /훅/ })).toHaveAttribute("aria-selected", "true");

    await dialog.getByTestId("where-settings-pick").click();
    await expect(dialog.getByTestId("where-settings-pick-answer")).toHaveAttribute("data-pick-outcome", "in-repository");
    await expect(dialog.getByTestId("where-settings-pick-answer")).toContainText("/Users/probe/dotfiles");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
