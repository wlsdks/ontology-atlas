import { expect, test, type Locator, type Page } from "@playwright/test";

import { HARNESS_SOURCE_ROOT, installHarnessRuntime, mountHarnessVault } from "./harness-tab-fixture";
import { waitForAnimationsDone } from "./settle";

/*
 * Where settings live: the popup that explains every agent settings scope: what each file is and what
 * the files read from every scope hold. Each Harness tab lists hooks from files outside the repository
 * under their own headings, and its quiet line counts the "My computer" hooks that tab lists. A hook's
 * detail opens on when it runs, who it reaches and whether its script is there.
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
      hook("PostToolUse", "bash .claude/hooks/check-generated-edit.sh", "Edit|Write|MultiEdit|NotebookEdit"),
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

/** The hook rows a person counts under the tab's "My computer" headings. */
async function userRows(tab: Locator): Promise<number> {
  return tab.locator('[data-scope-section="user"] [role=option]').count();
}

const SHOTS = process.env.HARNESS_SHOTS;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await waitForAnimationsDone(page.locator("body"));
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.describe("Where settings live", () => {
  test.use({ colorScheme: "dark" });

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

  test("a tab's outside line counts the rows under its My computer headings, and Show selects that hook", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await installHarnessRuntime(page);
    await installScopeBridge(page);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=guardrails");
    const guardrails = section(page, "guardrails");
    await expect(guardrails.getByTestId("scope-hook-list")).toBeVisible({ timeout: 60_000 });

    /* Guardrails lists the PreToolUse hooks only, not the Stop hook; one script both tools run is one row. */
    const line = guardrails.getByTestId("harness-outside-hooks");
    await expect(line).toContainText("내 컴퓨터 설정의 훅 1개도 이 저장소에서 실행돼요");
    expect(await lineCount(guardrails)).toBe(await userRows(guardrails));
    /* The list says where a hook lives in words; the jump row that looked like tabs is gone. */
    await expect(guardrails.locator("[data-scope-tab]")).toHaveCount(0);
    await expect(guardrails.locator('[data-scope-heading="user"]')).toContainText("내 컴퓨터 (모든 저장소)");
    await expect(guardrails.locator('[data-scope-heading="project"]')).toContainText("이 저장소 (팀과 공유)");

    const show = line.getByRole("button", { name: "내 컴퓨터 훅 보기" });
    await show.focus();
    await page.keyboard.press("Enter");
    const detail = page.getByTestId("scope-hook-detail");
    await expect(detail).toHaveAttribute("data-scope-hook", "scope:claude-user:PreToolUse:0:0");
    await expect(guardrails.locator('[role=option][data-scope-hook="scope:claude-user:PreToolUse:0:0"]')).toBeFocused();
    /* The first sentence says when it runs; the entry as written waits behind one disclosure. */
    await expect(detail.locator("[data-scope-source]")).toHaveText("Claude Code · 내 컴퓨터 설정");
    await expect(detail.locator("[data-scope-hook-when]")).toHaveText(
      "Claude Code가 터미널 명령을 실행하기 직전에 돌아요. 이 스크립트가 거절하면 그 일은 실행되지 않아요.",
    );
    await expect(detail).toContainText("나에게만, 이 컴퓨터의 모든 저장소에서");
    await expect(detail.getByTestId("scope-hook-excerpt")).toBeHidden();
    await detail.getByTestId("scope-hook-raw").click();
    const excerpt = detail.getByTestId("scope-hook-excerpt");
    await expect(excerpt).toContainText('"matcher": "Bash"');
    await expect(excerpt).toContainText('"command": "bash ~/.claude/hooks/agent-status.sh pre-tool"');
    await expect(guardrails.locator('[data-scope-file-note="truncated"]').first()).toContainText("이 파일의 훅 499개 중 처음 2개만");
    await expect(guardrails.locator('[data-scope-file-note="unknown-events"]').first()).toContainText("도구 문서에 없는 이벤트 2개");

    /* Under one tool the line counts that tool's list alone. */
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    await page.getByRole("option", { name: "Codex", exact: true }).click();
    await expect(line).toContainText("훅 1개");
    expect(await lineCount(guardrails)).toBe(await userRows(guardrails));

    /* Checks lists the Stop hook in its Edit stage, so that stage's line counts that one. */
    await page.getByTestId("harness-tool-chip").getByRole("combobox").click();
    await page.getByRole("option", { name: "전체", exact: true }).click();
    await page.goto("/ko/architecture/?view=checks");
    const checks = section(page, "checks");
    await checks.locator("#checks-stage-edit").click();
    await expect(checks.getByTestId("harness-outside-hooks")).toContainText("훅 1개", { timeout: 60_000 });
    expect(await lineCount(checks)).toBe(await userRows(checks));

    /* Context draws no such line: its hooks are not the question there. */
    await page.goto("/ko/architecture/?view=context");
    await expect(section(page, "context")).toBeVisible({ timeout: 60_000 });
    await expect(section(page, "context").getByTestId("harness-outside-hooks")).toHaveCount(0);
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
    await expect(detail).toContainText("내 컴퓨터 설정");

    await detail.getByTestId("scope-hook-raw").click();
    await detail.locator("[data-scope-explain-detail]").click();
    const dialog = page.getByTestId("where-settings");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("where-settings-detail")).toHaveAttribute("data-where-row", "user");
    await expect(dialog.getByTestId("where-settings-sum")).toContainText("4개");
    await expect(dialog.getByRole("tab", { name: /훅/ })).toHaveAttribute("aria-selected", "true");

    await dialog.getByTestId("where-settings-pick").click();
    await expect(dialog.getByTestId("where-settings-pick-answer")).toHaveAttribute("data-pick-outcome", "in-repository");
    await expect(dialog.getByTestId("where-settings-pick-answer")).toContainText("/Users/probe/dotfiles");

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("a Checks hook row says in a few words that it runs after a file edit, and its detail says it in one sentence", async ({ page }) => {
    await installHarnessRuntime(page);
    await installScopeBridge(page);
    await mountHarnessVault(page);
    for (const width of [1512, 1104]) {
      await page.setViewportSize({ width, height: 948 });
      await page.goto("/ko/architecture/?view=checks");
      const checks = section(page, "checks");
      const row = checks.locator('[role=option][data-scope-hook="scope:claude-project:PostToolUse:0:0"]');
      await row.click({ timeout: 60_000 });
      /* One line: the script and when it runs in plain words; the event and matcher as written are its title. */
      await expect(row.locator("[data-hook-when]")).toHaveText("파일 수정 후");
      await expect(row).not.toContainText("PostToolUse");
      await expect(row).toHaveAttribute("title", /PostToolUse Edit\|Write\|MultiEdit\|NotebookEdit/);
      const detail = page.getByTestId("scope-hook-detail");
      await expect(detail.locator("[data-scope-hook-when]")).toHaveText(
        "Claude Code가 파일을 고치거나 쓴 직후에 돌아요. 결과를 에이전트에게 알려 줘요.",
      );
      await expect(detail.locator("[data-scope-source]")).toHaveText("Claude Code · 이 저장소 설정");
      await expect(detail).toContainText("이 저장소에서 일하는 모든 사람");
      await expect(detail).toContainText("저장소에 커밋돼 있어서 팀원도 같은 훅을 받아요.");
      await shot(page, `checks-hook-${width}`);

      await page.goto("/ko/architecture/?view=guardrails");
      await section(page, "guardrails").locator('[role=option][data-scope-hook="scope:claude-project:PreToolUse:0:0"]').click({ timeout: 60_000 });
      await expect(page.getByTestId("scope-hook-detail").locator("[data-scope-hook-when]")).toContainText("직전에 돌아요");
      await page.getByTestId("scope-hook-detail").getByTestId("scope-hook-raw").click();
      await expect(page.getByTestId("scope-hook-detail").getByTestId("scope-hook-excerpt")).toBeVisible();
      await shot(page, `guardrails-hook-${width}`);

      /* A skill whose Codex copy differs: when it is read, then one neutral callout and the differing lines; a blank one counts but is not drawn. */
      await page.goto("/ko/architecture/?view=context");
      await section(page, "context").locator('[role=option][data-option-key="skill:.claude/skills/po-pass"]').click({ timeout: 60_000 });
      const file = page.getByTestId("harness-item-detail");
      await expect(file.locator("#harness-item-detail-title")).toHaveText("po-pass");
      await expect(file.locator("[data-harness-detail-path]")).toHaveText(".claude/skills/po-pass/SKILL.md");
      await expect(file.locator("[data-harness-read-when]")).toHaveText(
        "Claude Code가 이 스킬을 쓸 때만 전부 읽어요. 평소에는 이름과 설명만 읽어요.",
      );
      const callout = file.locator("[data-harness-drift-callout]");
      await expect(callout).toContainText("Codex용 복사본과 2줄이 달라요.");
      await expect(callout).toContainText("같은 스킬이 .agents/skills/po-pass/에도 있어요.");
      await expect(file.locator('[data-harness-drift-line="only-here"]')).toHaveCount(1);
      await expect(file.locator('[data-harness-drift-line="only-here"]')).toContainText("Codex에만 있는 줄");
      await expect(file.locator('[data-harness-drift-line="only-here"]')).toContainText("Diverged line.");
      await shot(page, `context-skill-${width}`);
      await file.getByTestId("harness-drift-both").click();
      await expect(page.getByTestId("harness-drift-both-dialog")).toContainText("Claude Code 파일에는 없는 줄 2개");
      await shot(page, `context-skill-both-${width}`);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("harness-drift-both-dialog")).toHaveCount(0);
    }
  });
});

/** This repository's Codex blocking entries: four guards under three shell matchers, one edit guard. */
const CODEX_ENTRIES = [
  ...["Bash", "exec_command", "functions.exec_command"].flatMap((matcher, group) =>
    ["block-npm-publish", "block-unsafe-git", "block-secret-read", "block-manual-landing"].map((name, handler) => ({
      ...hook("PreToolUse", `bash .codex/hooks/${name}.sh`, matcher, handler),
      group,
    })),
  ),
  { ...hook("PreToolUse", "bash .codex/hooks/block-generated-edit.sh", "Edit|Write|MultiEdit|NotebookEdit|apply_patch|functions.apply_patch"), group: 3 },
  { ...hook("PostToolUse", "bash .codex/hooks/fast-sensor.sh", "Edit|Write|MultiEdit|NotebookEdit|apply_patch|functions.apply_patch"), group: 0 },
];

const CLAUDE_ENTRIES = [
  ...["block-npm-publish", "block-unsafe-git", "block-manual-landing"].map((name, handler) =>
    hook("PreToolUse", `"\${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/${name}.sh"`, "Bash", handler),
  ),
  { ...hook("PreToolUse", `"\${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/block-generated-edit.sh"`, "Edit|Write|MultiEdit|NotebookEdit"), group: 1 },
  hook("PostToolUse", `"\${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/fast-sensor.sh"`, "Edit|Write|MultiEdit|NotebookEdit"),
];

const REPOSITORY_SCOPES = {
  ...SCOPES_FIXTURE,
  files: [
    file("claude-project", "claude-code", "project", `${HARNESS_SOURCE_ROOT}/.claude/settings.json`, CLAUDE_ENTRIES),
    file("claude-user", "claude-code", "user", `${HOME}/.claude/settings.json`, [
      hook("PreToolUse", "bash ~/.claude/hooks/agent-status.sh pre-tool", "Bash"),
      hook("Stop", "bash ~/.claude/hooks/agent-status.sh stop"),
    ]),
    file("codex-project", "codex", "project", `${HARNESS_SOURCE_ROOT}/.codex/hooks.json`, CODEX_ENTRIES),
  ],
};

test.describe("Harness hook lists", () => {
  test.use({ colorScheme: "dark" });

  test("a settings file lists one row per script, each on one line that says when it runs", async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 948 });
    await installHarnessRuntime(page);
    await installScopeBridge(page, REPOSITORY_SCOPES);
    await mountHarnessVault(page);
    await page.goto("/ko/architecture/?view=guardrails");
    const guardrails = section(page, "guardrails");
    const codex = guardrails.locator('[data-scope-section="project"]');
    await expect(codex.locator("[role=option]")).toHaveCount(5, { timeout: 60_000 });

    /* Thirteen Codex entries and Claude Code's guards are five scripts; the detail names each matcher. */
    const first = codex.locator("[role=option]").first();
    await expect(first.locator("[data-hook-when]")).toHaveText("명령 실행 전");
    await expect(codex.locator("[role=option]").filter({ hasText: "block-generated-edit.sh" }).locator("[data-hook-when]")).toHaveText("파일 수정 전");
    for (const row of await guardrails.locator("[role=option][data-scope-hook]").all()) {
      await expect(row.locator("[data-hook-when]")).toHaveCount(1);
      await expect(row).not.toContainText("PreToolUse");
      const box = await row.boundingBox();
      expect(box?.height ?? 0, "a hook row is one line").toBeLessThan(40);
    }
    /* The heading is one line and the Codex trust note waits in the detail. */
    await expect(guardrails.locator('[data-scope-file-note="codex-review"]')).toHaveCount(0);
    await expect(guardrails.locator("[data-harness-columns]")).toHaveCount(0);
    const heading = guardrails.locator('[data-scope-heading="project"]');
    expect((await heading.boundingBox())?.height ?? 0).toBeLessThan(48);

    /* A guard only Codex runs leads its detail with Codex's entries: one script under three shell matchers. */
    await codex.locator("[role=option]").filter({ hasText: "block-secret-read.sh" }).click();
    const detail = page.getByTestId("scope-hook-detail");
    await detail.getByTestId("scope-hook-raw").click();
    await expect(detail.locator("[data-scope-matchers] li")).toHaveText(["Bash", "exec_command", "functions.exec_command"]);
    /* The entries as written: three matcher groups of nine lines inside the event's two. */
    await expect(detail.getByTestId("scope-hook-excerpt")).toContainText("29줄");

    for (const width of [1512, 1104]) {
      await page.setViewportSize({ width, height: 948 });
      await page.goto("/ko/architecture/?view=guardrails");
      await expect(section(page, "guardrails").locator("[role=option]").first()).toBeVisible({ timeout: 60_000 });
      await shot(page, `left-guardrails-${width}`);
      await page.goto("/ko/architecture/?view=checks");
      const checks = section(page, "checks");
      await expect(checks.locator("[data-option-key]").first()).toBeVisible({ timeout: 60_000 });
      await shot(page, `left-checks-${width}`);
      await page.getByTestId("harness-scroll").evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
      await shot(page, `left-checks-end-${width}`);
      await page.goto("/ko/architecture/?view=context");
      await expect(section(page, "context").locator("[role=option]").first()).toBeVisible({ timeout: 60_000 });
      await shot(page, `left-context-${width}`);
    }
  });
});
