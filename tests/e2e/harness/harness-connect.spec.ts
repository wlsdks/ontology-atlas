import { expect, test, type Page } from "@playwright/test";

import { HARNESS_PROJECT_SLUG, HARNESS_SOURCE_ROOT, installHarnessRuntime, installUnboundHarnessRuntime, mountHarnessVault } from "../harness-tab-fixture";

/** Connecting the code folder in place: the folder's own repository is offered first, and the page opens on Context. */
test("Harness offers the open folder's own repository and opens Context once it is connected", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installUnboundHarnessRuntime(page);
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  await expect(page.getByTestId("code-folder-found")).toContainText(HARNESS_SOURCE_ROOT, { timeout: 30_000 });
  await expect(page.getByTestId("code-folder-pick")).toBeVisible();

  await page.getByTestId("code-folder-use").click();
  await expect(page.locator('[data-harness-section="context"]')).toBeVisible();
  await expect(page).toHaveURL(/[?&]view=context\b/);
});

const OWN_FILES = {
  "AGENTS.md": `# 이 폴더의 안내\n\n${"먼저 지도에 물어보세요. ".repeat(12)}\n\n`.concat("## 할 일\n\n본문이에요.\n\n".repeat(30)),
  "CLAUDE.md": "# 볼트\n\n@AGENTS.md\n",
  ".claude/skills/atlas-review/SKILL.md": "---\nname: atlas-review\ndescription: 볼트 점검. 어긋난 곳을 찾는다.\n---\n\n# 점검\n",
  ".mcp.json": JSON.stringify({ mcpServers: { "ontology-atlas": { command: "ontology-atlas-mcp" } } }),
};

test("a map with no code folder reads its own agent files, and connecting one from the list opens the repository's", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await installUnboundHarnessRuntime(page, OWN_FILES);
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  const list = page.getByTestId("harness-items");
  const guide = list.getByRole("option", { name: /^AGENTS\.md/ });
  await expect(guide).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  await expect(page.getByRole("tab")).toHaveCount(0);
  const text = page.getByTestId("harness-file-scroll");
  await expect(text.getByRole("heading", { name: "이 폴더의 안내" })).toBeVisible();
  await expect(page.getByTestId("harness-map-answer")).toBeInViewport({ ratio: 1 });

  // The keyboard's order: the list, the way to a code folder, the file's head, its text.
  // The offer to connect stands once the search for a repository has answered.
  await expect(page.getByTestId("code-folder-use")).toBeVisible();
  await guide.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("code-folder-use")).toBeFocused();
  await page.getByTestId("harness-copy-path").focus();
  await page.keyboard.press("Tab");
  await expect(text).toBeFocused();
  await page.keyboard.press("End");
  await expect.poll(() => text.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(2);

  await guide.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const skill = list.getByRole("option", { name: /^atlas-review/ });
  await expect(skill).toBeFocused();
  await expect(text.getByRole("heading", { name: "점검" })).toBeVisible();
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(list).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  await expect(skill, "coming back finds the same file chosen").toHaveAttribute("aria-selected", "true");

  await page.getByTestId("code-folder-use").click();
  await expect(page.getByRole("tab", { name: "가드레일" })).toBeVisible();
  await expect(page.getByTestId("harness-code-repository")).toHaveCount(0);
  await expect(page.locator('[data-harness-section="context"]')).toBeVisible();
});

const RECORD = ".ontology-atlas/project-sources.json";

async function openHarness(page: Page, record: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installHarnessRuntime(page, { vaultOverrides: { [RECORD]: record } });
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
}

const UNREAD_RECORDS = [
  { what: "damaged", record: "{ not json", says: "손상되어" },
  { what: "a newer Atlas's", record: JSON.stringify({ contractVersion: 2, bindings: [] }), says: "더 새 Atlas" },
];
for (const { what, record, says } of UNREAD_RECORDS) {
  test(`a connection record that is ${what} is said, and its link lands where the reason is read`, async ({ page }) => {
    await openHarness(page, record);
    await expect(page.getByTestId("harness-failed-reason")).toContainText("연결 기록을 읽지 못해서", { timeout: 30_000 });
    await expect(page.getByTestId("harness-retry")).toBeVisible();
    await page.getByTestId("harness-record-reason").click();
    await expect(page.getByTestId("map-project-source-error")).toContainText(says);
    await expect(page.getByTestId("map-project-source-error")).toBeInViewport({ ratio: 1 });
  });
}

/** Two folders connected to one project: the record is readable, and the stage cannot choose for the person. */
const TWO_FOLDERS = JSON.stringify({
  contractVersion: 1,
  bindings: [HARNESS_SOURCE_ROOT, `${HARNESS_SOURCE_ROOT}-old`].map((rootPath, at) => ({
    projectSlug: HARNESS_PROJECT_SLUG, sourceId: `src-${at}`, rootPath, kind: "folder", boundAt: "2026-09-10T00:00:00.000Z",
  })),
});

test("two connected folders lead to the panel that offers choosing one", async ({ page }) => {
  await openHarness(page, TWO_FOLDERS);
  const stage = page.getByTestId("harness-unread-stage");
  await expect(stage).toHaveAttribute("data-harness-unread", "no-source", { timeout: 30_000 });
  await stage.getByRole("link").click();
  await expect(page.getByRole("button", { name: "코드 폴더 다시 연결", exact: true })).toBeInViewport({ ratio: 1 });
});

test("a refused connection record leads to the panel that checks the code and writes it again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installHarnessRuntime(page);
  await page.addInitScript(() => {
    const runtime = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, ...rest: unknown[]): Promise<unknown> } }).__TAURI_INTERNALS__;
    const inner = runtime.invoke.bind(runtime);
    runtime.invoke = (command, ...rest) =>
      command === "scan_agent_files" ? Promise.reject("harness-binding-invalid: .: harness-binding-invalid") : inner(command, ...rest);
  });
  await mountHarnessVault(page);
  await page.getByTestId("app-nav-rail-item-architecture").click();
  const stage = page.getByTestId("harness-unread-stage");
  await expect(stage).toHaveAttribute("data-harness-unread", "binding-refused", { timeout: 30_000 });
  await stage.getByRole("link").click();
  await expect(page.getByRole("button", { name: "코드 확인하기", exact: true })).toBeInViewport({ ratio: 1 });
});
