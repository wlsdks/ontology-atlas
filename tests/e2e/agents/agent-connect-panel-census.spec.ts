import { expect, test } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";

/**
 * The installed app connects Claude Code and Codex by a press in their row's MCP lane; only the two files
 * Atlas neither writes nor reads back (Cursor's, Antigravity's) are handed over as a config to copy. The
 * ceilings are what the board measures there (1512x900): one copy action per such lane and no other, one
 * connect press per lane whose file is missing, all on the first screen, and a page that ends within that
 * screen. Another copy action means the hand-copy flow came back; a page taller than the window means
 * the first screen stopped holding the board.
 */
test("the agents board keeps every connect press on its first screen", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await page.getByTestId("app-nav-rail-item-agents").click();

  const board = page.getByTestId("agents-board");
  await expect(board).toBeVisible();
  await expect(board.locator('[data-testid^="agents-lane-mcp-"][data-path-state="ready"]').first()).toBeVisible();
  const census = await board.evaluate((root) => {
    const rows = [...root.querySelectorAll<HTMLElement>("[data-agent-row]")];
    const buttons = rows.flatMap((row) => [...row.querySelectorAll<HTMLElement>("button")]);
    const named = (button: HTMLElement) => `${button.textContent ?? ""} ${button.getAttribute("aria-label") ?? ""}`;
    const visible = (button: HTMLElement) => {
      const box = button.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < window.innerHeight;
    };
    const connect = buttons.filter((button) => (button.textContent ?? "").trim() === "연결");
    const byHandLanes = [...root.querySelectorAll('[data-testid^="agents-lane-mcp-"]')].filter((lane) =>
      lane.querySelector('[data-testid$="-copy-config"]'),
    );
    const slot = document.querySelector<HTMLElement>('[data-testid="app-shell-body-slot"]');
    return {
      rows: rows.length,
      copyTotal: buttons.filter((button) => /복사|copy/i.test(named(button))).length,
      connectPresses: connect.length,
      byHandLanes: byHandLanes.length,
      connectLanes: root.querySelectorAll('[data-testid^="agents-lane-mcp-"][data-path-state="ready"] button[data-state]').length,
      connectVisibleFirstScreen: connect.filter(visible).length,
      pageHeight: slot ? slot.scrollHeight + slot.getBoundingClientRect().top : document.documentElement.scrollHeight,
    };
  });
  await testInfo.attach("agents-board-census.json", { body: JSON.stringify(census, null, 2), contentType: "application/json" });
  expect(census.rows, "the board must hold its rows before measuring them").toBeGreaterThan(0);
  expect(census.byHandLanes, "Cursor and Antigravity are handed a config to copy").toBe(2);
  expect(census.copyTotal, "the app connects by a press: only the files it never writes are copied by hand").toBe(census.byHandLanes);
  expect(census.connectPresses, "one connect press per MCP lane whose file is missing").toBe(census.connectLanes);
  expect(census.connectPresses).toBeGreaterThan(0);
  expect(census.connectVisibleFirstScreen, "every connect press is on the first screen").toBe(census.connectPresses);
  expect(census.pageHeight, "the board's page ends within one 900px screen").toBeLessThanOrEqual(900);
});

test("an installed agent without the app's guard is drawn as not offering chat, never as connected", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const claude = {
    id: "claude-acp", label: "Claude Agent", verified: true, isolated: false, installable: false, icon: null, brandInk: null,
    description: "", website: null, license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, adapterPackage: null,
    state: "ready",
  };
  await installDesktopRailRuntime(page, {}, { fast: [claude], probed: [claude] });
  await mountDesktopVault(page, "ko");
  await page.getByTestId("app-nav-rail-item-agents").click();

  const lane = page.getByTestId("agents-lane-chat-claude-code");
  await expect(lane).toHaveAttribute("data-path-state", "none");
  await expect(lane).toContainText("앱 안 대화 없음");
  await expect(page.getByTestId("app-settings-runtime-chat-claude-acp")).toHaveCount(0);
  await expect(page.getByTestId("agents-wire-claude-code")).toHaveAttribute("data-wire", "dashed");
  await expect(page.getByTestId("agents-folder-reach")).toHaveAttribute("data-count", "0");
});

const CLAUDE_READY = {
  id: "claude-acp", label: "Claude Agent", verified: true, isolated: true, installable: false, icon: null, brandInk: null,
  description: "", website: null, license: null, launchKind: "npx", cliPath: "/fixture/cli", adapterPath: null, adapterPackage: null,
  state: "ready",
};

test("connecting an agent that is on this computer fills its MCP lane, makes its wire solid and counts it", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const claude = { ...CLAUDE_READY, isolated: false };
  await installDesktopRailRuntime(page, {}, { fast: [claude], probed: [claude] }, { writable: true });
  await page.goto("/ko/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail-item-agents").click();

  const lane = page.getByTestId("agents-lane-mcp-claude-code");
  await expect(lane).toHaveAttribute("data-path-state", "ready");
  await expect(page.getByTestId("agents-folder-reach")).toHaveAttribute("data-count", "0");
  await lane.getByRole("button").click();
  await expect(lane).toHaveAttribute("data-path-state", "open");
  await expect(page.getByTestId("agents-wire-claude-code")).toHaveAttribute("data-wire", "solid");
  await expect(page.getByTestId("agents-folder-reach")).toHaveAttribute("data-count", "1");
  const files = await page.evaluate(() => (window as unknown as { __stubFiles: Record<string, string> }).__stubFiles);
  expect(files[".mcp.json"]).toContain("ontology-atlas");
});

for (const tool of ['Codex', 'Claude Code'] as const) {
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

test("a config written for an agent that is not installed reads as written, never as connected", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const missing = { ...CLAUDE_READY, state: "cli-missing" };
  await installDesktopRailRuntime(page, {}, { fast: [missing], probed: [missing] }, { writable: true });
  await page.goto("/ko/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.getByTestId("app-nav-rail-item-agents").click();

  const lane = page.getByTestId("agents-lane-mcp-claude-code");
  await lane.getByRole("button").click();
  await expect(lane).toContainText("적어 둠");
  await expect(lane).toHaveAttribute("data-path-state", "ready");
  await expect(page.getByTestId("agents-wire-claude-code")).toHaveAttribute("data-wire", "dashed");
  await expect(page.getByTestId("agents-folder-reach")).toHaveAttribute("data-count", "0");
});

