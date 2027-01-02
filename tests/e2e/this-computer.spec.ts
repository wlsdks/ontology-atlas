import { expect, test, type Page } from "@playwright/test";

import type { LoadRead } from "../../src/shared/lib/work-status/tauri-work-status";

import { AXE_PATH } from "./axe-source-path";
import { MUCH, openCleanUp } from "./computer-clean-up-fixture";
import { CALM, everyKind, openResources, outsidePort } from "./monitor-resources-fixture";
import type { SampleSession } from "./monitor-sessions-fixture";
import { failedLoad, loadAt, openTimeline, passTime } from "./monitor-timeline-fixture";
import { waitForAnimationsDone } from "./settle";
import { bridgeCalls, failOnConsoleNoise, setEnded, setLoad } from "./work-status-bridge";

/** This computer at a glance, in the built app with made-up programs. What is worked out of a reading is proven in `src/views/this-computer/model/`. */

const GB = 1024 ** 3;
const agent = (folder: string, gb: number) => ({ tool: "codex" as const, folder: [folder], load: { cpuCores: 0.2, memoryBytes: gb * GB, stepCpuCores: null, commands: [], groups: [{ tool: "agent" as const, count: 1, cpuCores: 0.2, memoryBytes: gb * GB }] } });
const BUSY: LoadRead = {
  ...CALM,
  sessions: { 501: CALM.sessions[501]!, 502: CALM.sessions[502]! },
  mac: { ...CALM.mac!, cpuCores: 6 },
  outsidePrograms: {
    ...CALM.outsidePrograms!,
    rest: { programs: 7, count: 60, cpuCores: 0.1, memoryBytes: GB },
    agents: ["shop", "blog", "wiki", "notes", "maps", "games", "tools"].map((folder, index) => agent(folder, 1 - index / 10)),
  },
};
const SESSIONS: SampleSession[] = [
  { branch: "feat/one", pid: 501, name: "Rename the export", steps: [{ words: ["cargo", "test"], startedAgoS: 20, endedAgoS: null }] },
  { branch: "feat/two", pid: 502, name: "Shorten the notes", steps: [{ words: ["ls"], startedAgoS: 40, endedAgoS: 35 }] },
];
const sessionRow = (page: Page, name: string) => page.getByTestId("computer-session").filter({ hasText: name });
/** Until the page has drawn from `count` more readings: one comes every five seconds. */
const moreReadings = async (page: Page, count: number) => {
  const { loadSamples } = await bridgeCalls(page);
  await expect.poll(async () => (await bridgeCalls(page)).loadSamples).toBeGreaterThan(loadSamples + count - 1);
};
const open = async (page: Page) => {
  await openResources(page, BUSY, { samples: SESSIONS, width: 1728, height: 1085 });
  await page.getByTestId("monitor-see-all").click();
  await expect(page.getByTestId("computer-programs")).toBeVisible();
};

test.describe("This computer at a glance", () => {
  failOnConsoleNoise();

  for (const [width, height] of [[1280, 800], [1512, 945], [1920, 1050]] as const) {
    test(`stands every lane and bar on one axis at ${width}, and its last box on the foot`, async ({ page }) => {
      await openResources(page, BUSY, { samples: SESSIONS, width, height });
      await page.getByTestId("monitor-see-all").click();
      await expect(page.getByTestId("timeline-chart")).toBeVisible();
      await expect(page.getByTestId("computer-lane")).toHaveCount(2);
      const edges = (testId: string) => page.getByTestId(testId).evaluateAll((all) => all.map((each) => { const { left, right, bottom } = each.getBoundingClientRect(); return { left: Math.round(left), right: Math.round(right), bottom: Math.round(bottom) }; }));
      const [chart] = await edges("timeline-chart");
      for (const lane of await edges("computer-lane")) expect([lane.left + 8, lane.right - 8]).toEqual([chart!.left, chart!.right]);
      const list = await page.getByTestId("computer-overview").evaluate((inner) => Math.round(inner.getBoundingClientRect().bottom));
      expect((await edges("computer-programs"))[0]!.bottom).toBe(list);
    });
  }

  for (const width of [1040, 1440]) {
    test(`cuts no figure and no press at ${width}`, async ({ page }) => {
      await openResources(page, { ...BUSY, sessions: CALM.sessions }, { width, height: 800 });
      await page.getByTestId("monitor-see-all").click();
      await expect(page.getByTestId("computer-programs")).toBeVisible();
      expect(await page.getByTestId("computer-overview").evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
      const cut = await page.getByTestId("computer-overview").getByRole("listitem").evaluateAll((rows) => rows.flatMap((row) => {
        const edge = row.getBoundingClientRect().right;
        return [...row.querySelectorAll('button, [data-testid="computer-figure"]')].filter((each) => each.getBoundingClientRect().right > edge).map((each) => each.textContent);
      }));
      expect(cut).toEqual([]);
    });
  }

  test("says no zero for cores that were not read", async ({ page }) => {
    await open(page);
    const unread = <T extends { cpuCores: number | null }>(of: T): T => ({ ...of, cpuCores: null });
    await setLoad(page, {
      ...BUSY,
      sessions: Object.fromEntries(Object.entries(BUSY.sessions).map(([pid, load]) => [pid, { ...unread(load), groups: load.groups.map(unread) }])),
      mac: { ...BUSY.mac!, cpuCores: null },
      outsidePrograms: null,
    });
    await moreReadings(page, 2);
    await expect(page.getByTestId("computer-top")).toContainText("Measuring CPU");
    await expect(page.getByTestId("this-computer")).not.toContainText("0.0");
  });

  test("lights a row's own part of the bars, for the pointer and for the keyboard", async ({ page }) => {
    await open(page);
    const lit = page.locator('[data-testid="computer-part"][data-lit]');
    await sessionRow(page, "Shorten the notes").hover();
    await expect(lit).toHaveCount(2);
    expect(await lit.evaluateAll((all) => new Set(all.map((each) => each.getAttribute("data-part"))).size)).toBe(1);
    await page.mouse.move(0, 0);
    await expect(lit).toHaveCount(0);
    // Until the first reading of its own, the page shows the last one and opens no row.
    await expect(sessionRow(page, "Rename the export").getByRole("button")).toBeEnabled();
    // A press before it, so that the focus is one of the keyboard.
    await page.keyboard.press("Shift");
    await sessionRow(page, "Rename the export").getByRole("button").focus();
    await expect(lit).toHaveCount(2);
  });

  test("shows all agents and all programs at a press of the keyboard, which keeps its place", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("computer-agent")).toHaveCount(5);
    await page.getByTestId("computer-more-agents").press("Enter");
    await expect(page.getByTestId("computer-agent")).toHaveCount(7);
    const more = page.getByTestId("computer-more-programs");
    const before = await page.getByTestId("computer-program").count();
    await more.press("Enter");
    await expect(page.getByTestId("computer-program")).toHaveCount(BUSY.outsidePrograms!.programs.length);
    await expect(page.getByTestId("computer-programs-rest")).toContainText("7 other programs");
    await expect(more).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("computer-program")).toHaveCount(before);
    await expect(more).toBeFocused();
  });

  test("keeps the list where it is while a session opens beside it, and leads to Ports with the port of a server", async ({ page }) => {
    await open(page);
    const places = () => page.getByTestId("computer-overview").getByRole("listitem").evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().top)));
    const before = await places();
    await sessionRow(page, "Shorten the notes").getByRole("button").click();
    await expect(page.getByTestId("computer-running")).toBeVisible();
    await expect(page).toHaveURL(/session=k2/);
    expect(await places()).toEqual(before);
    await page.getByTestId("computer-close-session").click();
    await expect(sessionRow(page, "Shorten the notes").getByRole("button")).toBeFocused();
    const at = (agoS: number) => new Date(Date.now() - agoS * 1000).toISOString();
    await setEnded(page, [{ ports: [4411], name: null, runtime: "node", script: "docs.mjs", folder: ["shop"], worktreeId: "shop", startedAt: at(90), ended: { kind: "at", at: at(20) } }]);
    await setLoad(page, { ...BUSY, ports: [outsidePort(4410, null, { script: "vite.js", folder: ["shop"], startedAt: Math.floor(Date.now() / 1000) - 30 })] });
    await expect(page.getByTestId("computer-event").filter({ hasText: "Server stopped 4411" })).toHaveCount(1);
    await expect(page.getByTestId("computer-event").filter({ hasText: "Server started 4411" })).toHaveCount(1);
    await page.getByTestId("computer-happened").getByRole("button").filter({ hasText: "4410" }).click();
    await expect(page).toHaveURL(/view=ports.*port=4410/);
  });

  test("gives the room that is left to the strips and then to the ground of the last box, which ends with the area", async ({ page }) => {
    await open(page);
    const measure = () => page.evaluate(() => {
      const box = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      const [rows, heads] = [box("computer-sessions"), box("computer-top")];
      const foot = [...document.querySelectorAll('[data-testid="computer-foot"]')].at(-1)!.getBoundingClientRect();
      return { strip: Math.round(rows.top - heads.bottom), past: Math.round(foot.bottom - box("computer-area").bottom), row: Math.round(document.querySelector('[data-testid="computer-session"]')!.getBoundingClientRect().height) };
    });
    await page.getByRole("tab", { name: "At a glance" }).waitFor();
    await page.setViewportSize({ width: 1728, height: 1600 });
    await expect.poll(measure).toEqual({ strip: 60, past: 0, row: 56 });
    await page.setViewportSize({ width: 1728, height: 700 });
    await expect.poll(async () => { const { strip, past, row } = await measure(); return { strip, row, scrolls: past > 0 }; }).toEqual({ strip: 44, row: 40, scrolls: true });
  });

  test("asks Git what the lanes mark on this view, and nothing on Ports", async ({ page }) => {
    await open(page);
    const asked = async () => (await bridgeCalls(page)).invoked.filter(({ command }) => /file_pulse$|activity/.test(command) && !/pause|set_/.test(command)).length;
    await expect.poll(asked).toBeGreaterThan(0);
    await page.getByTestId("computer-views").getByRole("tab", { name: "Ports" }).click();
    await moreReadings(page, 1);
    const before = await asked();
    await moreReadings(page, 2);
    expect(await asked()).toBe(before);
  });
});

/** The accessibility ratchet opens this page with no figure in it, so the words that come with one are measured here. */
/** Pairs of words in the list that lie on one another, and words in the 8 px before its edge; what a box cuts off is not counted. */
const wordsInTheWay = (page: Page) => page.getByTestId("computer-list").evaluate((list) => {
  const walker = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  const seen: { words: string; left: number; right: number; top: number; bottom: number }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    let { left, right, top, bottom } = range.getBoundingClientRect();
    for (let box = node.parentElement; box && box !== list; box = box.parentElement) {
      const { overflowX, clipPath, position } = getComputedStyle(box);
      if (overflowX === "visible" && clipPath === "none") continue;
      const edge = box.getBoundingClientRect();
      [left, right, top, bottom] = [Math.max(left, edge.left), Math.min(right, edge.right), Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
      if (position === "absolute" && edge.width <= 1) right = left;
    }
    if (right - left > 1 && bottom - top > 1) seen.push({ words: node.textContent.trim(), left, right, top, bottom });
  }
  const edge = list.getBoundingClientRect().right - 8;
  const meet = seen.flatMap((one, index) => seen.slice(index + 1).filter((other) => Math.min(one.right, other.right) - Math.max(one.left, other.left) > 1 && Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 4).map((other) => `${one.words} | ${other.words}`));
  return { count: seen.length, inTheWay: [...meet, ...seen.filter(({ right }) => right > edge).map(({ words }) => `${words} | the edge`)] };
});
/** The list beside the agent panel in a window of 1440, and in one of 1040. */
const NARROW = [[928, 492], [1040, 604]] as const;

test.describe("This computer in a narrow list", () => {
  failOnConsoleNoise();

  test("at a glance has bars and no chart where its times would meet, and from the first width on has it whole", async ({ page }) => {
    await openTimeline(page, { width: 928, height: 1300, loadOf: (agoS) => ({ ...loadAt(agoS), ports: everyKind(), outsidePrograms: BUSY.outsidePrograms }) });
    const sessions = page.getByTestId("computer-session");
    for (const [width, list] of NARROW) {
      await page.setViewportSize({ width, height: 1300 });
      await expect.poll(() => page.getByTestId("computer-list").evaluate((element, asked) => Math.abs(element.getBoundingClientRect().width - asked), list)).toBeLessThanOrEqual(2);
      for (const drawn of ["timeline-chart", "computer-lane", "computer-high-line"]) await expect(page.getByTestId(drawn)).toHaveCount(0);
      await expect(sessions.getByTestId("computer-memory-bar")).toHaveCount(await sessions.count());
      const { count, inTheWay } = await wordsInTheWay(page);
      expect(count).toBeGreaterThan(30);
      expect(inTheWay).toEqual([]);
    }
    // The first window with a chart, where it is at its narrowest.
    await page.setViewportSize({ width: 1180, height: 1300 });
    for (const minutes of ["15 min", "5 min"]) {
      await page.getByRole("radio", { name: minutes, exact: true }).click();
      await expect(page.getByTestId("timeline-chart")).toBeVisible();
      await expect(sessions.getByTestId("computer-memory-bar")).toHaveCount(0);
      expect((await wordsInTheWay(page)).inTheWay).toEqual([]);
    }
  });

  // Low, or six worktrees would stand in one column at any width.
  test("in Ports lays no word and no port on another", async ({ page }) => {
    await openTimeline(page, { width: 928, height: 760, loadOf: (agoS) => ({ ...loadAt(agoS), ports: everyKind() }) });
    await page.getByRole("tab", { name: "Ports" }).click();
    await page.clock.runFor(1_500);
    for (const [width] of NARROW) {
      await page.setViewportSize({ width, height: 760 });
      await expect(page.getByTestId("ports-next-port").first().getByText(/^\d{4}$/)).toBeVisible();
      await expect.poll(async () => (await wordsInTheWay(page)).inTheWay).toEqual([]);
      const past = () => page.getByTestId("ports-next-port").evaluateAll((cells) => cells.flatMap((cell) => [...cell.querySelectorAll("button")].filter((each) => each.getBoundingClientRect().right > cell.getBoundingClientRect().right + 1).map((each) => each.textContent)));
      await expect.poll(past).toEqual([]);
    }
  });

  test("in Clean up lays no word on another", async ({ page }) => {
    await openCleanUp(page, MUCH, { branches: ["fix/typo"], width: 928, height: 1300 });
    for (const [width] of NARROW) {
      await page.setViewportSize({ width, height: 1300 });
      await expect(page.getByTestId("clean-up-row")).not.toHaveCount(0);
      await expect.poll(async () => (await wordsInTheWay(page)).inTheWay).toEqual([]);
    }
  });
});

test.describe("The words of This computer reach 4.5:1", () => {
  // The installed app's content security policy refuses the inline axe script.
  test.use({ bypassCSP: true });

  type Axe = { run: (all: Document, options: object) => Promise<{ passes: { nodes: unknown[] }[]; violations: { nodes: { html: string; failureSummary: string }[] }[] }> };
  const contrast = async (page: Page) => {
    if (!(await page.evaluate(() => "axe" in window))) await page.addScriptTag({ path: AXE_PATH });
    return page.evaluate(async () => {
      const { passes, violations } = await (window as unknown as { axe: Axe }).axe.run(document, { runOnly: ["color-contrast"] });
      return { read: passes.flatMap(({ nodes }) => nodes).length, faint: violations.flatMap(({ nodes }) => nodes.map(({ html, failureSummary }) => `${html} ${failureSummary}`)) };
    });
  };
  const expectLegible = async (page: Page, atLeast: number) => {
    await waitForAnimationsDone(page.locator("body"));
    const { read, faint } = await contrast(page);
    expect(faint).toEqual([]);
    expect(read, "words were there to measure").toBeGreaterThan(atLeast);
  };

  for (const [view, row, atLeast] of [["At a glance", "computer-figure", 40], ["Ports", "ports-server", 30]] as const) {
    test(`on ${view} where the last reading failed`, async ({ page }) => {
      await openTimeline(page, { width: 1512, height: 900, loadOf: (agoS) => ({ ...loadAt(agoS), ports: everyKind() }) });
      await page.getByRole("tab", { name: view }).click();
      await passTime(page, 5, 0, () => failedLoad);
      await page.clock.resume();
      await expect(page.getByTestId(row).first()).toBeVisible();
      await expect(page.getByText("could not read this computer's load").first()).toBeVisible();
      await expectLegible(page, atLeast);
    });
  }

  test("on Clean up once it ended", async ({ page }) => {
    await openCleanUp(page, MUCH, { width: 1512, height: 900 });
    await page.getByTestId("clean-up-press").click();
    await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "ended");
    await expectLegible(page, 30);
  });
});
