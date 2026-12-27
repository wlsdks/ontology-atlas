import { expect, test, type Page } from "@playwright/test";
import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { openFolderFromFirstRun } from "../open-folder";
import { openWikiPlace } from "../library/wiki-place";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { MAP_CHAT_DOOR } from "../map-chat-door";

async function openMapDock(page: Page, size = { width: 1512, height: 949 }) {
  await page.setViewportSize(size);
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'ko');
  await page.goto('/ko/?guides=off&e2e=1');
  await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  return harness;
}

async function openLibraryDock(page: Page) {
  await page.setViewportSize({ width: 1512, height: 949 });
  await seedFirstRunSeen(page);
  const harness = await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'ko');
  await page.goto('/ko/library/?guides=off&e2e=1');
  await openWikiPlace(page);
  await page.getByTestId('library-open-conversation').click();
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  return harness;
}

const composer = (page: Page) => page.getByTestId('acp-chat-panel').getByRole('textbox');

/** What holds focus, named the way a failure message can be read. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (!active || active === document.body) return 'BODY';
    return active.getAttribute('data-testid') ?? active.getAttribute('aria-label') ?? active.tagName;
  });

async function sendAndWaitForCard(page: Page, harness: Awaited<ReturnType<typeof installLibraryWorkHarness>>, text: string) {
  await composer(page).fill(text);
  await page.getByTestId('acp-chat-send').click();
  await harness.read(page);
  await expect(page.locator('[data-acp-entry="tool"]').first()).toBeVisible();
  await harness.wait(page);
  await expect(page.getByTestId('acp-permission-card')).toBeVisible();
}

test('the Library dock follows the same Escape rule and returns focus to its door', async ({ page }) => {
  await openLibraryDock(page);
  await expect.poll(() => focused(page), { message: 'opening left focus outside the composer' }).toBe('메시지');

  await composer(page).fill('자료실 초안');
  await composer(page).press('Escape');
  await expect(page.getByTestId('library-agent-dock-frame')).toHaveAttribute('data-dock-state', 'open');

  await composer(page).fill('');
  await composer(page).press('Escape');
  await expect(page.getByTestId('library-agent-dock-frame')).toHaveAttribute('data-dock-state', 'put-away');
  await expect.poll(() => focused(page), { message: 'putting the dock away dropped focus' }).toBe('library-open-conversation');
});

for (const dock of ['put-away', 'open'] as const) {
  test(`a name the map does not have goes from search to the message box, unsent, with the conversation ${dock}`, async ({ page }) => {
    await openMapDock(page);
    if (dock === 'put-away') {
      await page.getByTestId('analysis-workbench-close').click();
      await expect(composer(page)).toBeHidden();
    }
    await page.getByTestId('topology-concept-search').click();
    const search = page.getByRole('dialog').filter({ has: page.getByTestId('global-search-list') });
    await search.getByRole('combobox').fill('쿠폰중복zz');
    await page.getByTestId('global-search-ask-agent').click();
    await expect(search).toBeHidden();
    await expect(composer(page)).toHaveValue(/"쿠폰중복zz"/);
    await expect.poll(() => focused(page)).toBe('메시지');
  });
}

test('after Stop and after declining a write, focus is in the composer and the row says it was declined', async ({ page }) => {
  const harness = await openLibraryDock(page);
  await sendAndWaitForCard(page, harness, '정리해 줘');

  const row = page.locator('[data-acp-entry="tool"]').nth(1);
  // A write on the vault server's prefix the label table does not know reads as its kind.
  await expect(row).not.toContainText('write_wiki_file');
  // A running Korean row does not say the work is already done.
  await expect(page.locator('[data-acp-entry="tool"]').first()).not.toContainText('읽었어요');

  await page.getByTestId('acp-permission-reject').click();
  await expect.poll(() => focused(page), { message: 'answering the card dropped focus' }).toBe('메시지');
  await expect(row.getByTestId('acp-chat-tool-outcome')).toHaveText('거절함');
  await harness.finish(page);
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await expect(row.getByTestId('acp-chat-tool-outcome'), 'the declined write was reported as a failure').toHaveText('거절함');

  await composer(page).fill('다시 해 줘');
  await page.getByTestId('acp-chat-send').click();
  await expect(page.getByTestId('acp-chat-stop')).toBeVisible();
  await page.getByTestId('acp-chat-stop').click();
  await expect.poll(() => focused(page), { message: 'Stop dropped focus' }).toBe('메시지');
});

test('the resize handle and its focus mark lie inside the dock it resizes', async ({ page }) => {
  await openLibraryDock(page);
  const handle = page.getByTestId('acp-chat-resize');
  // Arrive by keyboard, so the focus mark being measured is the one a keyboard user sees.
  await handle.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect.poll(() => focused(page)).toBe('acp-chat-resize');
  const geometry = await page.evaluate(() => {
    const handleEl = document.querySelector('[data-testid="acp-chat-resize"]')!;
    const dock = document.querySelector('[data-testid="library-agent-dock"]')!.getBoundingClientRect();
    const box = handleEl.getBoundingClientRect();
    const style = getComputedStyle(handleEl);
    const midY = box.top + box.height / 2;
    // Every column of the handle is either the handle itself or its own line.
    const painted = [0.5, 2.5, 4.5, 6.5].map((dx) => {
      const top = document.elementFromPoint(box.left + dx, midY);
      return top === handleEl;
    });
    return { handle: [box.left, box.right], dock: [dock.left, dock.right], outlineOffset: style.outlineOffset, painted };
  });
  expect(geometry.handle[0], `handle ${geometry.handle} starts outside the dock ${geometry.dock}`).toBeGreaterThanOrEqual(geometry.dock[0]);
  expect(geometry.painted, 'part of the handle is not reachable where it is drawn').toEqual([true, true, true, true]);
  expect(geometry.outlineOffset, 'the focus mark is drawn outward, where the dock clips it').toBe('-2px');
});

test('at 1040×720 the permission card leaves the call it asks about in view', async ({ page }) => {
  const harness = await openMapDock(page, { width: 1040, height: 720 });
  await sendAndWaitForCard(page, harness, '첫째 줄\n둘째 줄\n셋째 줄\n넷째 줄\n다섯째 줄\n여섯째 줄\n일곱째 줄');
  const waiting = page.locator('[data-acp-entry="tool"][data-tool-phase="awaiting"]');
  await expect(waiting).toHaveCount(1);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const row = document.querySelector('[data-acp-entry="tool"][data-tool-phase="awaiting"]');
          if (!row) return 'no row';
          const box = row.getBoundingClientRect();
          const top = document.elementFromPoint(box.left + 24, box.top + box.height / 2);
          return top && row.contains(top) ? 'visible' : `covered by ${top?.closest('[data-testid]')?.getAttribute('data-testid') ?? top?.tagName}`;
        }),
      { message: 'the waiting call is not in view above the card' },
    )
    .toBe('visible');
});


test('returns to the map agent door when a pointer press does not focus buttons', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await seedFirstRunSeen(page);
  await installLibraryWorkHarness(page, {});
  await openFolderFromFirstRun(page, 'ko');
  await page.goto('/ko/?guides=off&e2e=1');
  const chip = page.getByTestId(MAP_CHAT_DOOR);
  const main = page.locator('main#main');
  await main.focus();
  // macOS WebKit leaves focus on the route container on a pointer press. Dispatch the
  // activation without Chromium's automatic button focus to exercise that path too.
  await chip.dispatchEvent('click');
  await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
  await page.getByTestId('analysis-workbench-close').click();
  await expect(chip).toBeFocused();
  await chip.press('Enter');
  await expect(chip).toHaveCount(0);
  await expect(page.getByTestId('acp-chat-composer').getByRole('textbox')).toBeFocused();
});

test.describe("agent destination chat", () => {
  // A quick detection does not establish login readiness. Codex must survive the
  // empty usable-list phase even when Claude is the first verified runner later.
  test('Agents opens the requested runner after the login scan completes', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const runners = [
      { id: 'claude-acp', label: 'Claude Code' },
      { id: 'codex-acp', label: 'Codex' },
    ].map(runner => ({ ...runner, verified: true, isolated: true, icon: null, brandInk: null, description: '', website: null, license: null, launchKind: 'npx', cliPath: '/fixture/cli', adapterPath: null, adapterPackage: null }));
    await installDesktopRailRuntime(page, {}, {
      fast: runners.map(runner => ({ ...runner, state: 'login-unknown' })),
      probed: runners.map(runner => ({ ...runner, state: 'ready' })),
    });
    await page.goto('/ko/?guides=off&e2e=1');
    await page.getByTestId('first-run-open').click();
    const agentsTile = page.getByTestId('app-nav-rail-item-agents');
    await agentsTile.click();
    await expect(page).toHaveURL(/\/ko\/agents\//);
    await expect(agentsTile).toHaveAttribute('aria-current', 'page');
    // A folder no agent reads yet lands on MCP; the runner is chosen on the chat tab.
    await page.getByTestId('agents-tab-agents').click();
    await expect(page.getByTestId('agents-plate-codex-acp')).toHaveAttribute('data-runtime-row-state', 'ready');
    await page.getByTestId('app-settings-runtime-chat-codex-acp').click();
    const panel = page.getByTestId('acp-chat-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('aria-label', /Codex/);
    const calls = await page.evaluate(() => (window as unknown as { __nativeCalls: { command: string }[] }).__nativeCalls);
    expect(calls.filter(call => call.command === 'acp_detect_runtimes').length).toBeGreaterThanOrEqual(4);
    expect(calls.map(call => call.command)).not.toContain('talk_open');
    await page.getByTestId('analysis-workbench-close').click();
    await expect(panel).toBeHidden();
  });


  test('a queued task without a named runner waits for verified detection', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const runtime = { id: 'claude-acp', label: 'Claude Code', verified: true, isolated: true, icon: null, brandInk: null, description: '', website: null, license: null, launchKind: 'npx', cliPath: '/fixture/cli', adapterPath: null, adapterPackage: null };
    await installDesktopRailRuntime(page, {}, {
      fast: [{ ...runtime, state: 'login-unknown' }],
      probed: [{ ...runtime, state: 'ready' }],
    });
    await page.addInitScript(() => {
      sessionStorage.setItem('ontology-atlas:agent-chat-intent:pending', JSON.stringify({ runtimeId: null, prompt: 'Inspect the existing structure.' }));
    });
    await page.goto('/ko/?guides=off&e2e=1');
    await page.getByTestId('first-run-open').click();
    await expect(page.getByTestId('acp-chat-panel')).toBeVisible();
    await expect(page.getByTestId('acp-chat-panel')).toHaveAttribute('aria-label', /Claude Code/);
    const calls = () => page.evaluate(() => (window as unknown as { __nativeCalls: { command: string; args?: { probeLogin?: boolean } }[] }).__nativeCalls);
    await expect.poll(async () => (await calls()).map(call => call.command), 'the task a person handed over is begun').toContain('talk_open');
    const made = await calls();
    const verified = made.findIndex(call => call.command === 'acp_detect_runtimes' && call.args?.probeLogin === true);
    expect(verified).toBeGreaterThanOrEqual(0);
    expect(made.slice(0, verified).map(call => call.command), 'begun before the sign-in was verified').not.toContain('talk_open');
  });
});

test.describe("agent connect panel census", () => {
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
});
