import { expect, test, type Page } from "@playwright/test";

import type { LoadRead } from "../../src/shared/lib/work-status/tauri-work-status";

import { FOUR_PIDS, REPO_ROOT, bridgeCalls, failOnConsoleNoise, monitorFour, openMonitorFour, openView, openWorkStatus, setLoad, setSessions } from "./work-status-bridge";

/**
 * Monitor's frame, with the bridge stubbed: Work and the three tabs of this computer in the address, one
 * selected session on each, Back, and this computer in the toolbar on every tab. The address's rules are proven in
 * `src/views/work-status/model/monitor-address.test.ts`, numbers and colours in
 * `src/shared/lib/work-status/signals/session-registry.test.ts`, which figure stands when in
 * `src/views/work-status/ui/bar/computer-vitals.test.ts`.
 */

const GB = 1024 ** 3;
const TABS = ["timeline", "resources", "worktrees"] as const;
const tab = (page: Page, key: string) => page.getByTestId(`monitor-tab-${key}`);
const query = (page: Page) => new URL(page.url()).search;
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
const vitals = (page: Page) => page.getByTestId("monitor-vitals");
const line = (page: Page, id: string) => page.locator(`[data-testid="worktree-line"][data-worktree-id="${id}"]`);
const sessionButton = (page: Page, id: string) => line(page, id).getByRole("button");

test.describe("Monitor's tabs", () => {
  failOnConsoleNoise();

  test("pushes a tab, walks back through them, and keeps the one on show when the rail is pressed", async ({ page }) => {
    await openMonitorFour(page, { view: "timeline" });
    for (const key of TABS) {
      await tab(page, key).click();
      await expect(tab(page, key)).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tabpanel")).toHaveAttribute("id", `monitor-tabpanel-${key}`);
      expect(query(page)).toBe(`?view=${key}`);
    }
    await page.goBack();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    await page.goForward();
    await expect(tab(page, "worktrees")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-workStatus").click();
    await expect.poll(() => new URLSearchParams(query(page)).get("view")).toBe("worktrees");
    await expect(tab(page, "worktrees")).toHaveAttribute("aria-selected", "true");
    // Work needs no name in the address, and the rail's marker must not hold the tab before it.
    await page.getByTestId("monitor-to-work").click();
    await expect(page.getByTestId("work-list")).toBeVisible();
    expect(new URLSearchParams(query(page)).get("view")).toBeNull();
  });

  test("opens Work in place of Sessions on a Mac, and leads from there to the computer", async ({ page }) => {
    await openMonitorFour(page, { view: "timeline" });
    await expect(tab(page, "timeline")).toBeVisible();
    await expect(tab(page, "sessions"), "no tab promises what is on Work").toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This computer");
    await expect(page.getByTestId("monitor-to-work")).toHaveText("Work");
    await page.getByTestId("monitor-to-work").click();
    await expect(page.getByTestId("work-list")).toBeVisible();
    await expect(page.getByTestId("work-elsewhere")).toContainText("3");
    await expect(page.getByTestId("monitor-row")).toHaveCount(0);
    await page.getByTestId("work-computer").click();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    await page.goBack();
    await expect(page.getByTestId("work-list")).toBeVisible();
  });

  test("marks one session, carries it to the next tab and lets it go", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    const entries = await historyLength(page);
    await sessionButton(page, "feat-export-csv").click();
    await expect(line(page, "feat-export-csv")).toHaveAttribute("data-marked", "true");
    await expect(page.locator("[data-marked]")).toHaveCount(1);
    // Nothing of the session itself is in the address: no pid, name or id.
    expect(query(page)).toMatch(/^\?view=worktrees&session=k\d+$/);
    const selected = query(page).split("&")[1];

    await sessionButton(page, "feat-chart-colors").click();
    await expect(line(page, "feat-chart-colors")).toHaveAttribute("data-marked", "true");
    expect(await historyLength(page), "selecting within a tab adds no step to Back").toBe(entries);
    await sessionButton(page, "feat-export-csv").click();

    await tab(page, "timeline").click();
    await expect(page.locator("[data-testid=timeline-watch][aria-current=true]")).toContainText("Export as CSV");
    await tab(page, "resources").click();
    expect(query(page)).toBe(`?view=resources&${selected}`);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toHaveCount(1);
    await expect(page.locator("[data-testid=monitor-programs-row][data-marked]")).toContainText("Export as CSV");
    await page.goBack();
    await page.goBack();
    await expect(line(page, "feat-export-csv")).toHaveAttribute("data-marked", "true");

    // Pressed again, or Escape: nothing is selected, and the tab stays.
    await sessionButton(page, "feat-export-csv").click();
    await expect(page.locator("[data-marked]")).toHaveCount(0);
    expect(query(page)).toBe("?view=worktrees");
    await sessionButton(page, "feat-export-csv").click();
    await expect(page.locator("[data-marked]")).toHaveCount(1);
    await page.getByTestId("work-status-reads-open").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("work-status-session-list-panel")).toHaveCount(0);
    await expect(page.locator("[data-marked]"), "the open panel takes the first Escape").toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-marked]")).toHaveCount(0);
    expect(query(page)).toBe("?view=worktrees");
  });

  test("names the longest wait beside the tabs, opens it on Work, and says it once", async ({ page }) => {
    const four = await openMonitorFour(page);
    const pill = page.getByTestId("monitor-waiting-pill");
    await expect(page.getByTestId("work-elsewhere")).toHaveText(/3$/);
    await expect(page.getByTestId("work-row")).toHaveCount(1);
    await expect(pill, "Work shows the request itself").toHaveCount(0);
    const spoken = page.getByRole("status").filter({ hasText: "Date format" });
    await expect(spoken).toHaveCount(1);
    await expect(spoken).toContainText("git push -u origin fix/date-format");

    await openView(page, "worktrees");
    await expect(pill).toContainText("Date format");
    await expect(pill).toHaveAccessibleName(/^Date format · .+ · 4 min$/);
    await pill.click();
    await expect(page.getByTestId("work-elsewhere-stage").getByTestId("running-ask-command")).toHaveText("git push -u origin fix/date-format");
    expect(query(page)).toMatch(/^\?session=k\d+$/);
    await page.goBack();
    await expect(tab(page, "worktrees")).toHaveAttribute("aria-selected", "true");

    await setSessions(page, four.sessions.map((session) => ({ ...session, state: "working" as const })));
    await expect(pill).toHaveCount(0);
  });

  test("keeps each session's number away from the page, and starts over for another repository", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    await expect(sessionButton(page, "chore-lint-rules")).toHaveCount(1);
    await sessionButton(page, "chore-lint-rules").click();
    const kept = query(page);
    const numbers = () => page.getByTestId("worktree-line").locator("[data-session-number]").evaluateAll((tiles) => tiles.map((tile) => `${tile.closest("[data-worktree-id]")!.getAttribute("data-worktree-id")}:${tile.getAttribute("data-session-number")}`));
    const before = await numbers();
    expect(before).toHaveLength(4);

    await page.getByTestId("app-nav-rail").getByTestId("app-nav-rail-item-library").click();
    await expect(page.getByTestId("monitor-worktrees")).toHaveCount(0);
    await page.goBack();
    await expect(line(page, "chore-lint-rules")).toHaveAttribute("data-marked", "true");
    expect(query(page)).toBe(kept);
    expect(await numbers()).toEqual(before);

    // The picker answers another folder from now on.
    await page.evaluate((other) => {
      const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (command, args) => (command === "pick_source_directory" ? Promise.resolve(other) : invoke(command, args));
    }, `${REPO_ROOT}-two`);
    await page.getByTestId("work-status-choose").click();
    await expect(page.getByTestId("work-list")).toBeVisible();
    expect(query(page)).toBe("");
    await openView(page, "worktrees");
    await sessionButton(page, "chore-lint-rules").click();
    expect(query(page), "a key is never given twice").not.toBe(kept);
  });
});

/** Four sessions under one load sample of this computer. */
const sampleWith = (load: LoadRead, mac: Partial<NonNullable<LoadRead["mac"]>>): LoadRead => ({
  ...load,
  mac: { memoryUsedBytes: 41 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 5.9, coreCount: 12, gpuPercent: 31, loadAverage1: 4.1, ...mac },
});

/** Each text in the toolbar that is cut, leaves the window, stands on another or is under 11.5 px. */
const toolbarProblems = (page: Page) =>
  page.locator("[data-page-toolbar]").evaluate((root) => {
    const problems: string[] = [];
    const bounds = root.getBoundingClientRect();
    const strip = root.querySelector("[role=tablist]")!;
    if (strip.scrollWidth > strip.clientWidth) problems.push(`the tabs scroll by ${strip.scrollWidth - strip.clientWidth} px`);
    const boxes = [...root.querySelectorAll<HTMLElement>("[role=tab], [data-testid=monitor-waiting-pill], [data-vital], [data-testid=work-status-reads-open]")].map((element) => ({ name: element.textContent || "reads", box: element.getBoundingClientRect() }));
    for (const [at, { name, box }] of boxes.entries()) {
      if (box.right > bounds.right + 0.5) problems.push(`${name}: leaves the toolbar`);
      const next = boxes[at + 1];
      if (next && next.box.left < box.right - 0.5) problems.push(`${name}: stands on ${next.name}`);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() && parseFloat(getComputedStyle(node.parentElement!).fontSize) < 11.5) problems.push(`${node.textContent}: under 11.5 px`);
    }
    return problems;
  });

/** Each space in the waiting pill, tile to words to its end, that is not the one it is drawn with. */
const pillGaps = (page: Page) =>
  page.getByTestId("monitor-waiting-pill").evaluate((pill) => {
    const bounds = pill.getBoundingClientRect();
    const drawn: { text: string; left: number; right: number }[] = [];
    const walker = document.createTreeWalker(pill, NodeFilter.SHOW_TEXT);
    const tile = pill.querySelector("[data-session-number]")!;
    drawn.push({ text: "tile", left: tile.getBoundingClientRect().left, right: tile.getBoundingClientRect().right });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (tile.contains(node)) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.width === 0 || (box.top + box.bottom) / 2 >= bounds.bottom) continue;
      drawn.push({ text: node.textContent!, left: box.left, right: Math.min(box.right, node.parentElement!.getBoundingClientRect().right) });
    }
    const gaps = drawn.slice(1).map((part, at) => ({ after: drawn[at]!.text, px: part.left - drawn[at]!.right, wanted: 8 }));
    gaps.push({ after: drawn.at(-1)!.text, px: bounds.right - drawn.at(-1)!.right, wanted: 12 });
    return gaps.filter(({ px, wanted }) => Math.abs(px - wanted) > 1).map(({ after, px, wanted }) => `${Math.round(px)} px after ${after}, not ${wanted}`);
  });

test.describe("Monitor's toolbar", () => {
  failOnConsoleNoise();

  for (const locale of ["en", "ko"] as const) {
    test(`stands CPU, memory and ports in the same place on every tab with figures (${locale})`, async ({ page }) => {
      const four = monitorFour(Date.now());
      const [first] = four.load.ports!;
      const twoPorts = [first!, { ...first!, ports: [5173] }];
      await openWorkStatus(page, four.rows, four.activity, { width: 1512, height: 900, view: "timeline", locale, sessions: four.sessions, load: { ...sampleWith(four.load, { cpuCores: 10.9 }), ports: twoPorts }, pulse: four.pulse });
      for (const width of [1512, 1040]) {
        await page.setViewportSize({ width, height: 800 });
        const right = new Set<number>();
        for (const key of TABS) {
          await tab(page, key).click();
          await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(/10\.9\s*\/\s*12/);
          await expect(vitals(page).locator('[data-vital="memory"]')).toContainText(/41\s*\/\s*64/);
          await expect(vitals(page).locator('[data-vital="ports"]')).toContainText(":3000");
          await expect(vitals(page).getByTestId("monitor-meter").filter({ visible: true })).toHaveCount(width >= 1400 && key !== "resources" ? 2 : 0);
          expect(await toolbarProblems(page), `${key} at ${width}`).toEqual([]);
          right.add(await vitals(page).evaluate((element) => Math.round(element.getBoundingClientRect().right)));
        }
        expect([...right], "the figures end at one place on every tab").toHaveLength(1);
      }
    });
  }

  // How much room is left over differs with the figures. The three tabs of a Mac leave the name room even at the
  // window's least width, 1040, so a narrower page is what shows it go.
  for (const cpuCores of [5.6, 10.9]) {
    test(`gives up the pill's age, then its name, and leaves no hole where they stood (${cpuCores} cores)`, async ({ page }) => {
      const four = await openMonitorFour(page, { view: "worktrees" });
      const [first] = four.load.ports!;
      await setLoad(page, { ...sampleWith(four.load, { cpuCores }), ports: [first!, { ...first!, ports: [5173] }] });
      await expect(vitals(page).locator('[data-vital="cpu"]')).toContainText(`${cpuCores}`, { timeout: 15_000 });
      const pill = page.getByTestId("monitor-waiting-pill");
      await expect(pill).toBeVisible();
      const name = pill.getByText("Date format");
      for (const width of [1040, 1100, 1199, 1200, 1300, 1399, 1400, 1440, 1512, 1800, 940]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(() => pillGaps(page), { message: `at ${width}` }).toEqual([]);
        // A frame may still be owed between the new size and the pill's own measure.
        await expect.poll(() => toolbarProblems(page), { message: `at ${width}` }).toEqual([]);
        if (width === 940) await expect(name, "no room for the name").toBeHidden();
        if (width !== 1800) continue;
        await expect(name, "room again, and both return").toBeVisible();
        await expect(pill.getByText("4 min")).toBeVisible();
      }
    });
  }

  test("draws the selected tab's underline whole, on the toolbar's rule", async ({ page }) => {
    await openMonitorFour(page, { view: "timeline" });
    for (const key of TABS) {
      await tab(page, key).click();
      const seen = () => tab(page, key).evaluate((button) => {
        const list = button.closest("[role=tablist]")!;
        const strip = list.getBoundingClientRect();
        const line = list.querySelector("[data-selection-indicator]")!.getBoundingClientRect();
        return Math.min(line.bottom, strip.bottom) - Math.max(line.top, strip.top);
      });
      await expect.poll(seen, { message: key }).toBe(2);
    }
  });

  test("stands Choose repository on the page name's line", async ({ page }) => {
    await openMonitorFour(page, { view: "timeline" });
    await expect(vitals(page)).toBeVisible();
    // The bar's slash is set in the button's size and shares the name's baseline, so equal boxes are one line.
    const apart = () => page.locator("[data-page-header-crumbs]").evaluate((crumbs) => {
      const bottom = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!);
        return range.getBoundingClientRect().bottom;
      };
      const slash = [...crumbs.children].find((element) => element.textContent === "/")!;
      return Math.abs(bottom(slash) - bottom(crumbs.querySelector("[data-testid=work-status-choose]")!));
    });
    await expect.poll(apart).toBeLessThanOrEqual(0.5);
  });

  test("starts the tabs on the text edge of what stands under them", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    for (const width of [1040, 1440, 2400]) {
      await page.setViewportSize({ width, height: 900 });
      const left = (selector: string) => page.locator(selector).first().evaluate((element) => element.getBoundingClientRect().left);
      const apart = async () => Math.abs((await left("[data-testid=monitor-tab-timeline] span span")) - (await left("[data-testid=worktree-group-unfinished] h2")));
      await expect.poll(apart, { message: `at ${width}` }).toBeLessThanOrEqual(9);
    }
  });

  test("follows each sample, marks an overload, and opens Resources from a figure or a port", async ({ page }) => {
    const four = await openMonitorFour(page, { view: "worktrees" });
    await setLoad(page, sampleWith(four.load, { cpuCores: 11.6, loadAverage1: 34}));
    const cpu = vitals(page).locator('[data-vital="cpu"]');
    await expect(cpu).toContainText("11.6Overloaded", { timeout: 15_000 });

    await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThanOrEqual(2);
    const asks = (await bridgeCalls(page)).sent.filter((sent) => sent.includes("sessionPids"));
    const last = JSON.parse(asks.at(-1)!) as { sessionPids: number[]; stepStartsMs?: Record<string, number> };
    expect(last.sessionPids.toSorted(), "every listed session's pid rides the ask").toEqual(Object.values(FOUR_PIDS).toSorted());
    expect(Object.keys(last.stepStartsMs ?? {}).map(Number).toSorted(), "with the start of each step still running").toEqual([FOUR_PIDS.csv, FOUR_PIDS.dates, FOUR_PIDS.colours]);

    await page.getByTestId("monitor-open-resources").click();
    expect(query(page)).toBe("?view=resources");
    await tab(page, "worktrees").click();
    await vitals(page).getByRole("button", { name: ":3000" }).click();
    await expect(tab(page, "resources")).toHaveAttribute("aria-selected", "true");
    expect(query(page), "the port is not in the address").toBe("?view=resources");
  });

  test("leaves with its switch and comes back with the next sample", async ({ page }) => {
    await openMonitorFour(page, { view: "worktrees" });
    const cpu = vitals(page).locator('[data-vital="cpu"]');
    await expect(cpu).toContainText(/4\.5\s*\/\s*12/);
    const load = page.getByTestId("work-status-read-load");
    await page.getByTestId("work-status-reads-open").click();
    await expect(page.getByTestId("work-status-read-files").getByRole("radio"), "the file names read has no switch").toHaveCount(0);
    await load.getByRole("radio", { name: "Off" }).click();
    await expect.poll(async () => (await bridgeCalls(page)).loadOn).toBe(false);
    await expect(vitals(page)).toHaveText("CPU offMemory offPorts off");
    const samplesWhileOff = (await bridgeCalls(page)).loadSamples;
    await load.getByRole("radio", { name: "On" }).click();
    await expect(cpu).toContainText(/4\.5\s*\/\s*12/);
    expect((await bridgeCalls(page)).loadSamples).toBeGreaterThan(samplesWhileOff);
  });
});
