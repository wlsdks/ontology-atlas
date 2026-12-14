import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The installed app connects Claude Code and Codex by a press in the MCP tab; only the two files Atlas
 * neither writes nor reads back (Cursor's, Antigravity's) are handed over as a config to copy. Each
 * agent's detail offers one press at most: a connect press where the file is missing, a copy where
 * Atlas never writes it. Another copy, or a connect press for a hand-copied file, means the hand-copy
 * flow came back; the list and the detail must both sit on the first 900px screen.
 */
test("the MCP tab offers one press per agent, and copies only the files Atlas never writes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await page.getByTestId("app-nav-rail-item-agents").click();
  await page.getByTestId("agents-tab-mcp").click();

  const mcp = page.getByTestId("agents-mcp");
  await expect(mcp).toBeVisible();
  const census: Record<string, { state: string | null; presses: string[]; onFirstScreen: boolean }> = {};
  for (const id of ["claude-code", "codex", "cursor", "antigravity"]) {
    await page.getByTestId(`agents-row-${id}`).click();
    const lane = page.getByTestId(`agents-lane-mcp-${id}`);
    await expect(lane).toBeVisible();
    census[id] = await lane.evaluate((root) => {
      const presses = [...root.querySelectorAll<HTMLElement>("button")];
      const box = root.getBoundingClientRect();
      return {
        state: root.getAttribute("data-path-state"),
        presses: presses.map((press) => (press.textContent ?? "").trim()),
        onFirstScreen: presses.every((press) => press.getBoundingClientRect().bottom <= window.innerHeight) && box.top < window.innerHeight,
      };
    });
  }
  await testInfo.attach("agents-mcp-census.json", { body: JSON.stringify(census, null, 2), contentType: "application/json" });
  for (const id of ["claude-code", "codex"]) {
    expect(census[id]!.presses, `${id}: one connect press while its file is missing`).toEqual(["연결"]);
  }
  for (const id of ["cursor", "antigravity"]) {
    expect(census[id]!.presses, `${id}: handed a config to copy, never a connect press`).toEqual(["설정 복사"]);
  }
  for (const [id, entry] of Object.entries(census)) {
    expect(entry.state, id).toBe("ready");
    expect(entry.onFirstScreen, `${id}: the press is on the first screen`).toBe(true);
  }
});

const CLAUDE_READY = {
  id: "claude-acp", label: "Claude Agent", verified: true, isolated: true, installable: false, icon: null, brandInk: null,
  description: "", website: null, license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, adapterPackage: null,
  state: "ready",
};

test("only an agent on this computer reads as connected once its config is written", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  // Claude is installed but runs without the app's guard; Codex is not installed at all.
  const claude = { ...CLAUDE_READY, isolated: false };
  const codex = { ...CLAUDE_READY, id: "codex-acp", label: "Codex", state: "cli-missing" };
  await installDesktopRailRuntime(page, {}, { fast: [claude, codex], probed: [claude, codex] }, { writable: true });
  await page.goto("/ko/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail-item-agents").click();
  // A folder no agent reads yet lands on MCP; this walk starts from the chat detail.
  await page.getByTestId("agents-tab-agents").click();

  const claudeDetail = page.getByTestId("app-settings-runtime-claude-acp");
  await expect(claudeDetail).toContainText("앱 안 대화 없음");
  await expect(page.getByTestId("app-settings-runtime-chat-claude-acp")).toHaveCount(0);
  await claudeDetail.getByTestId("agents-chat-to-mcp-claude-code").click();

  const claudeMcp = page.getByTestId("agents-lane-mcp-claude-code");
  await claudeMcp.getByRole("button", { name: /연결/ }).click();
  await expect(claudeMcp).toHaveAttribute("data-path-state", "open");
  await expect(page.getByTestId("agents-row-claude-code")).toHaveAttribute("data-path-state", "open");

  await page.getByTestId("agents-row-codex").click();
  const codexMcp = page.getByTestId("agents-lane-mcp-codex");
  await codexMcp.getByRole("button", { name: /연결/ }).click();
  await expect(codexMcp).toContainText("적어 둠");
  await expect(codexMcp).toHaveAttribute("data-path-state", "ready");

  const files = await page.evaluate(() => (window as unknown as { __stubFiles: Record<string, string> }).__stubFiles);
  expect(files[".mcp.json"]).toContain("ontology-atlas");
  expect(files[".codex/config.toml"]).toContain("ontology-atlas");
});

for (const tool of ['Codex'] as const) {
  test(`the connection check follows ${tool} without requiring the other host`, async ({ page }) => {
    await page.setViewportSize({ width: 1512, height: 982 });
    const entry = { command: '/Applications/Ontology Atlas.app/Contents/MacOS/ontology-atlas-mcp', args: [], env: { OATLAS_VAULT: '.' } };
    const path = tool === 'Codex' ? '.codex/config.toml' : '.mcp.json';
    const absent = tool === 'Codex' ? '.mcp.json' : '.codex/config.toml';
    const body = tool === 'Codex'
      ? `[mcp_servers.ontology-atlas]\ncommand = ${JSON.stringify(entry.command)}\nargs = []\n[mcp_servers.ontology-atlas.env]\nOATLAS_VAULT = "."\n`
      : JSON.stringify({ mcpServers: { 'ontology-atlas': entry } });
    await installDesktopRailRuntime(page, { [path]: body }, undefined, { writable: true });
    await page.goto('/ko/?guides=off');
    await page.getByTestId('first-run-open').click();
    await page.getByTestId('app-nav-rail-item-agents').click();
    await page.getByTestId('agents-tab-mcp').click();
    const opener = page.getByTestId('agent-setup-verify-open');
    // Reproduce WebKit pointer activation: clicking need not move DOM focus onto a button.
    await opener.evaluate((button) => button.addEventListener('mousedown', (event) => event.preventDefault(), { once: true }));
    await opener.click();
    const dialog = page.getByTestId('agent-setup-verify-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('agent-setup-status-summary')).toContainText('1/2');
    await expect(dialog.getByTestId('agent-setup-status-next')).not.toContainText(absent);
    const readyRow = dialog.locator('dl > div').filter({ has: page.locator('dt', { hasText: tool }) });
    await expect(readyRow.locator('dd')).toContainText(tool === 'Codex' ? 'codex mcp list' : '/mcp');
    const pendingRow = dialog.locator('dl > div').filter({ has: page.locator('dt', { hasText: tool === 'Codex' ? 'Claude Code' : 'Codex' }) });
    await expect(pendingRow.locator('dd')).toContainText(absent);
    await expect(pendingRow.locator('dd')).not.toContainText(tool === 'Codex' ? '/mcp' : 'codex mcp list');
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    // Use the next key during the exit, with normal motion, rather than waiting for it to settle.
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '닫기', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    const files = await page.evaluate(() => (window as unknown as { __stubFiles: Record<string, string> }).__stubFiles);
    expect(files[path]).toBe(body);
    expect(files[absent]).toBeUndefined();
  });
}
