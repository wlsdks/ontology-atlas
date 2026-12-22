import { expect, test, type Page } from "@playwright/test";

import { REPO_ROOT, bridgeCalls, failOnConsoleNoise, installWorkStatusBridge, main, monitorFour, openWorkStatus, setHidden, setLoad, type OpenOptions } from "./work-status-bridge";
import { seedFirstRunSeen } from "./first-run-seed";

/**
 * Every state of Monitor's frame (`docs/specs/2026-12-22-work-monitor.md`, States), with the bridge
 * stubbed: with no repository there is no toolbar, and with one a figure that was not read is a
 * word. Each tab's own rows are in its own spec.
 */

const NO_SOURCE = { kind: "unknown", why: "no-source" } as const;
const vitals = (page: Page) => page.getByTestId("monitor-vitals");
const stage = (page: Page) => page.getByTestId("work-status-stage");
const toolbar = (page: Page) => page.locator("[data-page-toolbar]");
const tab = (page: Page, key: string) => page.getByTestId(`monitor-tab-${key}`);
/** Any figure at all, such as `0 / 12` or a port. */
const A_FIGURE = /\d/;

async function openFour(page: Page, options: OpenOptions = {}) {
  const four = monitorFour(Date.now());
  await openWorkStatus(page, four.rows, four.activity, { width: 1440, height: 900, sessions: four.sessions, load: four.load, pulse: four.pulse, ...options });
  return four;
}

/** Answers `work_status_read` with `status` from the page's first ask. */
const answerRead = (page: Page, status: string) =>
  page.addInitScript((said) => {
    let internals: { invoke: (command: string, args?: unknown) => Promise<unknown> } | undefined;
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true,
      get: () => internals,
      set(value: { invoke: (command: string, args?: unknown) => Promise<unknown> }) {
        const invoke = value.invoke.bind(value);
        value.invoke = (command, args) =>
          invoke(command, args).then((answer) => (command === "work_status_read" ? { ...(answer as object), status: said, worktrees: [] } : answer));
        internals = value;
      },
    });
  }, status);

test.describe("Monitor's states", () => {
  failOnConsoleNoise();

  test("no folder: the choice alone, with no toolbar", async ({ page }) => {
    await seedFirstRunSeen(page);
    await installWorkStatusBridge(page, [main]);
    await page.goto("/en/work-status/");
    await expect(stage(page)).toHaveAttribute("data-work-status-state", "choose");
    await expect(toolbar(page)).toHaveCount(0);
  });

  for (const [status, action] of [
    ["ungranted", "work-status-choose"],
    ["unreadable", "work-status-choose"],
    ["not-repository", "work-status-choose"],
    ["git-refused", "work-status-read-again"],
    ["git-missing", null],
  ] as const) {
    test(`${status}: its stage and way on, with no toolbar`, async ({ page }) => {
      await answerRead(page, status);
      await openFour(page);
      await expect(stage(page)).toHaveAttribute("data-work-status-state", status);
      await expect(toolbar(page)).toHaveCount(0);
      if (action) await expect(page.getByTestId(action)).toBeVisible();
    });
  }

  test("reading: the labels stand without a figure", async ({ page }) => {
    await openFour(page);
    await expect(vitals(page)).toContainText(A_FIGURE);
    // Another folder is chosen and its first read has not answered.
    await page.evaluate((other) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => {
        if (command === "pick_source_directory") return Promise.resolve(other);
        return /^work_status_(read|load)$/.test(command) ? new Promise(() => {}) : invoke(command, args);
      };
    }, `${REPO_ROOT}-two`);
    await page.getByTestId("work-status-choose").click();
    await expect(vitals(page)).toHaveText("CPUMemoryPorts");
    await expect(page.locator("main#main")).toHaveAttribute("aria-busy", "true");
    await expect(tab(page, "sessions"), "no count is known yet").toHaveText("Sessions");
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("monitor-worktrees")).toHaveText("Reading");
  });

  test("a failed read: words, one spoken line, and the figures return with the next sample", async ({ page }) => {
    const four = await openFour(page, { load: { status: "failed", worktrees: {}, outside: [], sessions: {}, mac: null } });
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    await setLoad(page, four.load);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(/4\.5\s*\/\s*12/, { timeout: 15_000 });
  });

  test("a sample without ports: only the ports say so", async ({ page }) => {
    const { load } = monitorFour(Date.now());
    await openFour(page, { load: { ...load, ports: null } });
    await expect(vitals(page).locator('[data-vital="ports"]')).toHaveText("Ports not read");
    await expect(vitals(page).locator('[data-vital="memory"]')).toContainText(/24\s*\/\s*32/);
  });

  test("no port: a read zero is a figure", async ({ page }) => {
    const { load } = monitorFour(Date.now());
    await openFour(page, { load: { ...load, ports: [] } });
    await expect(vitals(page).getByRole("button", { name: "Ports 0" })).toBeVisible();
  });

  test("the session list off: the page says so and the figures stand", async ({ page }) => {
    await openFour(page);
    await page.getByTestId("work-status-reads-open").click();
    await page.getByTestId("work-status-read-session-list").getByRole("radio", { name: "Off" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-status-session-list")).toHaveText("Session status off");
    await expect(tab(page, "sessions"), "the programs are still known").toContainText("4");
    await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(/4\.5\s*\/\s*12/);
  });

  test("hidden, then back: the last figures stay with their age and the ports go", async ({ page }) => {
    const four = await openFour(page);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "read");
    await setHidden(page, true);
    await page.evaluate(() => {
      const now = Date.now.bind(Date);
      Date.now = () => now() + 3 * 60_000;
    });
    // Rust answers nothing while it starts its first sample again.
    await setLoad(page, null);
    await setHidden(page, false);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "old");
    await expect(vitals(page).getByTestId("monitor-vitals-age")).toHaveText("3 min ago");
    await expect(vitals(page).locator('[data-vital="ports"]')).toHaveCount(0);
    await setLoad(page, four.load);
    await expect(vitals(page).locator('[data-vital="cpu"]')).toHaveAttribute("data-vital-state", "read", { timeout: 15_000 });
    await expect(vitals(page).locator('[data-vital="ports"]')).toContainText(":3000");
  });

  test("worktrees: what is left in each, and what Git did not answer is not called unchanged", async ({ page }) => {
    const { rows, activity } = monitorFour(Date.now());
    const unread = { ...activity["feat-chart-colors"], uncommitted: null as unknown as number };
    await openFour(page);
    await tab(page, "worktrees").click();
    const line = (id: string) => page.locator(`[data-testid="worktree-line"][data-worktree-id="${id}"]`);
    await expect(line("feat-export-csv")).toHaveAttribute("data-left", "files");
    await expect(line("feat-export-csv")).toContainText("2 not committed");
    await expect(line("feat-export-csv").getByTestId("worktree-files")).toHaveAttribute("data-shown", "2");
    await expect(line("chore-lint-rules")).toContainText("2 commits, not merged");

    await page.goto("about:blank");
    await openWorkStatus(page, rows, { ...activity, "feat-chart-colors": unread }, { width: 1440, height: 900 });
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("worktree-group-unfinished").locator('[data-worktree-id="feat-chart-colors"]')).toContainText("Not read");
  });

  test("only the main checkout: one line says so", async ({ page }) => {
    await openWorkStatus(page, [main], {}, { width: 1440, height: 900 });
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("monitor-only-main")).toHaveText("Only the main checkout is here");
    await expect(page.getByTestId("work-status-cleanup")).toHaveCount(0);
  });

  test("Windows: opens on Worktrees, and the other tabs say what is not read", async ({ page }) => {
    const { rows } = monitorFour(Date.now());
    await openFour(page, { agentProcessesRead: NO_SOURCE, load: NO_SOURCE, pulse: null });
    await expect(tab(page, "worktrees")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("worktree-line")).toHaveCount(rows.length);
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    for (const key of ["sessions", "timeline", "resources"]) {
      await tab(page, key).click();
      await expect(page.getByTestId("monitor-platform")).toContainText("On Windows, Atlas reads worktrees only");
    }
  });

  test("Linux: Timeline and Resources say what is not read, and Worktrees is whole", async ({ page }) => {
    const { rows } = monitorFour(Date.now());
    await openFour(page, { load: NO_SOURCE, pulse: null });
    await expect(vitals(page)).toHaveText("CPU not readMemory not readPorts not read");
    expect(await vitals(page).textContent()).not.toMatch(A_FIGURE);
    for (const key of ["timeline", "resources"]) {
      await tab(page, key).click();
      await expect(page.getByTestId("monitor-platform")).toContainText("On Linux, Atlas reads which agent works in which worktree");
    }
    await tab(page, "worktrees").click();
    await expect(page.getByTestId("monitor-platform")).toHaveCount(0);
    await expect(page.getByTestId("worktree-line")).toHaveCount(rows.length);
    expect((await bridgeCalls(page)).loadSamples, "a system without load is asked once").toBe(1);
  });
});
