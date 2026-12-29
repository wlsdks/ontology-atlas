import { expect, test, type Locator, type Page } from "@playwright/test";

import type { Acts, Operations } from "../../src/shared/lib/atlas-client/call";
import type { ServerStop } from "../../src/shared/lib/work-status/tauri-work-status";

import { CALM, everyKind, LOADED, longestNames, openPorts, openResources, outsidePort, sessionServers, sessionPort, TWELVE_LOADED, withLoad } from "./monitor-resources-fixture";
import { FIVE, TWELVE } from "./monitor-sessions-fixture";
import { buildOutputAnswers } from "../helpers/build-output-answers";
import { bridgeCalls, failOnConsoleNoise, openView, row, setBuildOutput, setHidden, setLoad, setRows, setStop } from "./work-status-bridge";

/**
 * The panel of this computer with the bridge stubbed: its bars, its list of ports and that of who uses it, and the
 * one act that ends something. Its rules are unit tests beside the code; here they meet
 * the real page, its five-second samples and a browser's own focus.
 */

failOnConsoleNoise();

const tab = (page: Page) => page.getByTestId("monitor-resources");
const port = (page: Page, number: number) => page.locator(`[data-testid="monitor-port"][data-port="${number}"]`);
const stopButton = (row: Locator) => row.getByTestId("monitor-stop-server");
const question = (page: Page) => page.getByTestId("monitor-stop-question");
const outcome = (row: Locator) => row.getByTestId("monitor-stop-outcome");
// measurement window: a press answers nothing for half a second, and the page shows no sign of its end.
const guardOver = (page: Page) => page.waitForTimeout(600);
const DISK = buildOutputAnswers();
/** A sample every five seconds, and a slow machine. */
const NEXT_SAMPLE = { timeout: 15_000 };

test("both lists are as high, and no port stands over the name beside it", async ({ page }) => {
  await openResources(page, withLoad(CALM, { ports: longestNames() }), { locale: "ko", list: "who" });
  const top = async () => (await tab(page).boundingBox())!.y;
  const before = await top();
  await openPorts(page);
  expect(await top()).toBe(before);
  const more = page.getByTestId("monitor-more-ports");
  const [numbers, name] = await port(page, 8080).evaluate((row) => [...row.querySelectorAll("button, [title]")].map((each) => each.getBoundingClientRect()).sort((a, b) => b.right - a.right).map(({ left, right }) => ({ left, right })));
  expect(numbers!.left).toBeGreaterThan(name!.right);
  await more.focus();
  await expect(page.locator(".atlas-tooltip")).toContainText("8080 8081 8082");
});

const stops = async (page: Page) => (await bridgeCalls(page)).stopsAsked;

/** Every port row's place, by port. */
const places = (page: Page) =>
  page.getByTestId("monitor-port").evaluateAll((rows) => rows.map((row) => {
    const { y, height } = row.getBoundingClientRect();
    return { port: Number((row as HTMLElement).dataset.port), y: Math.round(y), height: Math.round(height) };
  }));

type Place = Awaited<ReturnType<typeof places>>[number];

/** The row of `open` grew downward and nothing else changed: no row above it moved, and those below only made room. */
function expectOnlyRoomMade(before: Place[], now: Place[], open: number) {
  const at = before.findIndex((row) => row.port === open);
  const grown = now[at]!.height - before[at]!.height;
  expect(grown).toBeGreaterThanOrEqual(0);
  expect(now).toEqual(before.map((row, index) => (index < at ? row : index === at ? { ...row, height: row.height + grown } : { ...row, y: row.y + grown })));
}

async function sayYes(page: Page, number: number, answer: ServerStop) {
  await setStop(page, answer);
  await stopButton(port(page, number)).click();
  await guardOver(page);
  await page.getByTestId("monitor-stop-confirm").click();
}

test("the question names its port, focuses Cancel, moves no row above and sends one stop", async ({ page }) => {
  await openResources(page, CALM);
  const before = await places(page);
  await stopButton(port(page, 3000)).click();
  await expect(question(page)).toContainText("Stop the server on :3000?");
  await expect(question(page)).toContainText("About 0.4 GB");
  await expect(page.getByTestId("monitor-stop-cancel")).toBeFocused();
  expectOnlyRoomMade(before, await places(page), 3000);

  // The second click of a double click lands where the first did.
  await page.getByTestId("monitor-stop-confirm").click();
  await expect(question(page)).toBeVisible();
  expect(await stops(page)).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(stopButton(port(page, 3000))).toBeFocused();

  await sayYes(page, 3000, { kind: "stopped", memoryBytes: 0.4 * 1024 ** 3 });
  await expect(outcome(port(page, 3000))).toHaveAttribute("data-status", "stopped");
  await expect(outcome(port(page, 3000))).toContainText("0.4 GB");
  await expect(port(page, 5173)).toBeFocused();
  expect(await stops(page)).toEqual([11]);
  expect(await places(page)).toEqual(before);
});

for (const [width, locale] of [[1440, "en"], [1440, "ko"], [1040, "en"], [1040, "ko"]] as const) {
  test(`the question keeps its air above the next row, and its buttons their place, at ${width} in ${locale}`, async ({ page }) => {
    await openResources(page, CALM, { width, height: width === 1040 ? 720 : 900, locale });
    // Under the programs at 1040: brought into sight first, so no press scrolls the page.
    await port(page, 5173).evaluate((row) => row.scrollIntoView({ block: "center" }));
    const before = await places(page);
    await stopButton(port(page, 5173)).click();
    expectOnlyRoomMade(before, await places(page), 5173);
    await page.keyboard.press("Escape");

    await stopButton(port(page, 3000)).click();
    const buttons = () => question(page).getByRole("button").evaluateAll((each) => each.map((button) => button.getBoundingClientRect().toJSON() as unknown));
    const appeared = await buttons();
    const row = (await port(page, 3000).boundingBox())!;
    const words = (await question(page).boundingBox())!;
    expect(words.y - row.y).toBeGreaterThanOrEqual(10);
    expect(row.y + row.height - (words.y + words.height)).toBeGreaterThanOrEqual(10);
    await guardOver(page);
    expect(await buttons()).toEqual(appeared);
  });
}

for (const answer of [{ kind: "stopped", memoryBytes: null }, { kind: "still-running", ports: [3000] }, { kind: "port-closed", memoryBytes: null }, { kind: "port-held", ports: [3000] }, { kind: "again", ports: [3000] }, { kind: "not-stopped", code: "server-changed" }, { kind: "ended-unchecked" }, { kind: "unknown" }] satisfies ServerStop[]) {
  test(`a stop answered "${answer.kind}" says so in its row`, async ({ page }) => {
    await openResources(page, CALM);
    const before = await places(page);
    await sayYes(page, 3000, answer);
    await expect(outcome(port(page, 3000))).toHaveAttribute("data-status", answer.kind);
    await expect(outcome(port(page, 3000))).not.toContainText("GB");
    await expect(stopButton(port(page, 3000))).toHaveCount(["stopped", "port-closed", "port-held", "ended-unchecked"].includes(answer.kind) ? 0 : 1);
    await expect(stopButton(port(page, 5173))).toBeEnabled();
    // The longest answer takes a second line in a narrow column, downward.
    expectOnlyRoomMade(before, await places(page), 3000);
  });
}

test("a stop that was not taken up asks again, and a second yes is a new decision", async ({ page }) => {
  await openResources(page, CALM);
  await sayYes(page, 3000, { kind: "not-stopped", code: "processes-unread" });
  await expect(question(page)).toContainText("Nothing was stopped on :3000.Atlas could not read which programs are running, so it changed nothing.");
  await expect(page.getByTestId("monitor-stop-cancel")).toBeFocused();
  expect(await stops(page)).toEqual([11]);
  await setStop(page, { kind: "stopped", memoryBytes: null });
  await guardOver(page);
  await page.getByTestId("monitor-stop-confirm").click();
  await expect(outcome(port(page, 3000))).toHaveAttribute("data-status", "stopped");
  expect(await stops(page)).toEqual([11, 11]);
});

test("a question keeps the offer it was drawn from while the list changes under it", async ({ page }) => {
  await openResources(page, CALM);
  await stopButton(port(page, 3000)).click();
  const before = await places(page);
  await setLoad(page, withLoad(CALM, { mac: { ...CALM.mac!, memoryUsedBytes: 32 * 1024 ** 3 }, ports: [sessionPort(1420, 502, 20), sessionPort(3000, 502, 21), sessionPort(5173, 504, 12)] }));
  await expect(page.getByTestId("work-computer"), "the new sample is here").toContainText(/Memory\s*50%/, NEXT_SAMPLE);
  expect(await places(page)).toEqual(before);
  await setStop(page, { kind: "not-stopped", code: "server-changed" });
  await page.getByTestId("monitor-stop-confirm").click();
  await expect(outcome(port(page, 3000))).toHaveAttribute("data-status", "not-stopped");
  expect(await stops(page)).toEqual([11]);
  await expect(port(page, 1420)).toBeVisible();
});

test("hiding the page closes the question without a word, and its button waits for the next sample", async ({ page }) => {
  await openResources(page, CALM);
  await stopButton(port(page, 3000)).click();
  await setHidden(page, true);
  await expect(question(page)).toHaveCount(0);
  await setHidden(page, false);
  await expect(stopButton(port(page, 3000))).toBeEnabled(NEXT_SAMPLE);
  await expect(stopButton(port(page, 3000))).toBeFocused();
  await expect(page.getByTestId("monitor-stop-outcome")).toHaveCount(0);
  expect(await stops(page)).toEqual([]);
});

test("a program outside sessions has no Stop, and two programs on one port have a row each", async ({ page }) => {
  await openResources(page, withLoad(CALM, { ports: [sessionPort(3000, 502, 11), sessionPort(5173, 504, null), outsidePort(5000, "ControlCenter"), outsidePort(5000, "Sample Relay")] }));
  await expect(port(page, 5000)).toHaveCount(2);
  await expect(port(page, 5000).filter({ hasText: "Sample Relay" })).toHaveCount(1);
  await expect(page.getByTestId("monitor-stop-server")).toHaveCount(1);
});

for (const [width, height] of [[1040, 720], [1440, 900], [1728, 1000]] as const) {
  test(`every kind of server says what, where, whose and how long at ${width}`, async ({ page }) => {
    await openResources(page, withLoad(CALM, { ports: everyKind() }), { width, height, buildOutput: DISK.somethingToClear });
    for (const [number, ...words] of [
      [5173, "vite.js", "main-5", "running 41 min"],
      [3000, "vite.js", "storefront", "running 1 h 8 min"],
      [3110, "3111", "serve-built-folder.mjs", "needs-context", "running 2 h 17 min"],
      [3247, "vite.js", "walk-map-canvas", "running 2 h"],
      [11434, "Ollama", "over 1 day"],
      [5000, "7000", "AirPlay Receiver", "macOS", "over 2 days"],
    ] as const) for (const word of words) await expect(port(page, number)).toContainText(word);
    for (const [whose, ports] of [["Agent outside this repository", 1], ["Outside sessions", 3], ["Apps and macOS", 2]] as const) await expect(page.getByRole("list", { name: whose }).getByTestId("monitor-port")).toHaveCount(ports);
    await expect(page.getByTestId("monitor-stop-server")).toHaveCount(1);
    await expect(port(page, 5173).getByTestId("monitor-stop-server")).toHaveCount(1);
    await expect.poll(() => tab(page).evaluate((element) => element.scrollHeight - element.clientHeight), "the list scrolls, and the panel does not").toBe(0);
  });

  for (const locale of ["en", "ko", "ja", "zh"] as const) {
    test(`the longest names stay in their row and apart at ${width} in ${locale}`, async ({ page }) => {
      await openResources(page, withLoad(CALM, { ports: longestNames() }), { width, height, locale });
      const escaped = await page.getByTestId("monitor-port").evaluateAll((rows) => rows.flatMap((row) => {
        const room = row.getBoundingClientRect();
        const edge = row.closest("section")!.getBoundingClientRect().right;
        return [...row.querySelectorAll("span:not(.sr-only), p, button")]
          .filter((part) => {
            const box = part.getBoundingClientRect();
            return box.width > 0 && (box.right > Math.min(room.right, edge) + 0.5 || box.bottom > room.bottom + 0.5 || box.top < room.top - 0.5);
          })
          .map((part) => part.textContent);
      }));
      expect(escaped).toEqual([]);
      // Two worktrees whose names differ in their last character, which stays when they are cut.
      for (const [number, end] of [[5173, "e-v2"], [5174, "e-v3"]] as const) {
        const kept = port(page, number).getByText(end, { exact: true });
        await expect(kept).toBeVisible();
        expect(await kept.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      }
    });
  }
}

test("a server on two ports is one row, and its question names both and stops one process", async ({ page }) => {
  await openResources(page, withLoad(CALM, { ports: sessionServers() }), { width: 1040, height: 720 });
  const vite = port(page, 4400);
  await expect(vite).toContainText("440024678");
  await stopButton(vite).click();
  await expect(question(page)).toContainText("Stop the server on :4400, :24678?");
  await expect(question(page)).toContainText("The session keeps working and may start it again.");
  await setStop(page, { kind: "not-stopped", code: "server-changed" });
  await guardOver(page);
  await page.getByTestId("monitor-stop-confirm").click();
  await expect(outcome(vite)).toContainText("Nothing was stopped.");
  expect(await stops(page)).toEqual([14]);
});

test("on the narrowest page every figure of the programs lies inside it, and nothing scrolls sideways", async ({ page }) => {
  await openResources(page, TWELVE_LOADED, { samples: TWELVE, width: 834, height: 1112, list: "who" });
  const cut = await tab(page).evaluate((element) => {
    const edge = element.getBoundingClientRect().left + element.clientWidth - parseFloat(getComputedStyle(element).paddingRight);
    const figures = [...element.querySelectorAll('[data-testid="monitor-programs"] .tabular-nums')];
    return { figures: figures.length > 10, cut: figures.filter((figure) => figure.getBoundingClientRect().right > edge + 0.5).map((figure) => figure.textContent), sideways: element.scrollWidth - element.clientWidth };
  });
  expect(cut).toEqual({ figures: true, cut: [], sideways: 0 });
});

test("the bars hold every session's part and end at the figure of this computer", async ({ page }) => {
  await openResources(page, LOADED);
  for (const [id, share] of [["cpu", 14.4 / 18], ["memory", 34 / 64]] as const) {
    const parts = page.getByTestId(`monitor-bar-${id}`).locator("[data-part]");
    expect(await parts.count()).toBeGreaterThan(FIVE.length);
    expect(await parts.last().evaluate((part) => (part.getBoundingClientRect().right - part.parentElement!.getBoundingClientRect().left) / part.parentElement!.getBoundingClientRect().width)).toBeCloseTo(share, 1);
  }
  await expect(page.getByTestId("monitor-bar-cpu")).toContainText("3.6 free");
  await expect(page.getByTestId("monitor-bar-memory")).toContainText("30.0 free");
});

test("a pressed program row marks its session's port", async ({ page }) => {
  await openResources(page, CALM, { list: "who" });
  await page.getByTestId("monitor-programs-row").nth(1).click();
  await openPorts(page);
  await expect(port(page, 3000)).toHaveAttribute("data-marked", "true");
  await expect(port(page, 5173)).not.toHaveAttribute("data-marked", "true");
});

test("with the read off there is one sentence and the switch, and no figure", async ({ page }) => {
  await openResources(page, CALM);
  await page.getByTestId("work-status-reads-open").click();
  await page.getByTestId("work-status-read-load").getByRole("radio").nth(1).click();
  await page.keyboard.press("Escape");
  await expect(tab(page)).not.toContainText(/\d/);
  await page.getByTestId("monitor-load-turn-on").click();
  await expect(port(page, 3000)).toBeVisible(NEXT_SAMPLE);
});

test("with no session the computer's own programs and ports stand alone", async ({ page }) => {
  await openResources(page, withLoad(CALM, { sessions: {}, ports: [outsidePort(5000, "ControlCenter")] }), { samples: [] });
  await expect(page.getByTestId("monitor-port")).toHaveCount(1);
  await page.getByTestId("monitor-computer-tab").getByRole("radio").first().click();
  await expect(page.getByTestId("monitor-programs-row")).toHaveCount(0);
  await expect(page.getByTestId("monitor-programs")).toContainText("Sample Models");
});

for (const width of [1040, 1440]) {
  test(`twelve sessions at ${width} fold the small ones and pass no edge`, async ({ page }) => {
    await openResources(page, TWELVE_LOADED, { samples: TWELVE, width, height: width === 1040 ? 720 : 900, list: "who" });
    await expect(page.getByTestId("monitor-programs-row")).toHaveCount(10);
    await expect(page.getByTestId("monitor-programs-small")).toContainText("10");
    await expect(page.getByTestId("monitor-programs-small")).toContainText("12");
    expect(await tab(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  });
}

const disk = (page: Page) => page.getByTestId("monitor-disk");
const diskLine = (page: Page) => page.getByTestId("monitor-disk-line");
const diskAct = (page: Page) => page.getByTestId("monitor-disk-act");
/** What the page sent under the name of an operation, in order. */
const sentTo = async (page: Page, operation: keyof Operations | keyof Acts) => (await bridgeCalls(page)).invoked.filter(({ command }) => command === operation).map(({ args }) => JSON.parse(args) as unknown);
const diskAsks = async (page: Page) => (await sentTo(page, "build_output_read")).length;

for (const [width, locale] of [[1440, "en"], [1440, "ko"], [1040, "en"], [1040, "ko"], [1040, "ja"], [1040, "zh"]] as const) {
  test(`every state of the disk keeps the lists in place and its words on their line at ${width} in ${locale}`, async ({ page }) => {
    await openResources(page, CALM, { width, height: 900, locale, buildOutput: DISK.somethingToClear });
    const { onAnotherSystem: _system, noOutput, ...offered } = DISK;
    const place = async () => (await page.getByTestId("monitor-computer-body").boundingBox())!.y;
    const stands = await place();
    const show = async (answer: (typeof DISK)[keyof typeof DISK], line: string) => {
      await setBuildOutput(page, answer);
      await openView(page, "worktrees");
      await openView(page, "resources");
      await expect(disk(page)).toHaveAttribute("data-line", line);
    };
    const lines = {
      measuring: "measuring", somethingToClear: "line", measuringAgain: "line", clearing: "clearing", clearingAll: "clearing", stopping: "clearing", awaitingSpace: "clearing", endedAndMeasuring: "result",
      endedWithMore: "resultShort", endedWithNothingMore: "result", freeSpaceDidNotGrow: "noGain", failed: "failed", nothingToClear: "nothing",
      ruleChecked: "ruleChecked", ruleCleared: "ruleResult", ruleClearing: "clearing", ruleMissed: "ruleMissed", ruleRunsOut: "nothing", ruleFailed: "failed", ruleGainedNothing: "noGain",
    } satisfies Record<keyof typeof offered, string>;
    const cut = () => disk(page).evaluate((block) => {
      const room = block.getBoundingClientRect();
      const act = block.querySelector('[data-testid="monitor-disk-act"]')?.getBoundingClientRect();
      const line = block.querySelector('[data-testid="monitor-disk-line"]')!.getBoundingClientRect();
      const note = block.querySelector('[data-testid="monitor-disk-note"]');
      const words = document.createRange();
      if (note) words.selectNodeContents(note);
      return [line.right > (act ? act.left - 8 : room.right) + 0.5 && "line", note && words.getBoundingClientRect().right > room.right + 0.5 && "note", act && act.right > room.right + 0.5 && "button"].filter(Boolean);
    });
    for (const [state, line] of Object.entries(lines) as [keyof typeof lines, string][]) {
      await show(offered[state], line);
      expect({ state, y: await place(), height: (await disk(page).boundingBox())!.height, cut: await cut() }).toEqual({ state, y: stands, height: 48, cut: [] });
    }
    await show(noOutput, "none");
    await expect(page.getByTestId("monitor-disk-note")).toHaveText("");
    expect(await place()).toBe(stands);
  });
}

test("the panel ends lower when the disk's block goes, and the ports stay where they are", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.measuring });
  await expect(disk(page)).toBeVisible();
  const before = await places(page);
  const top = (await tab(page).boundingBox())!.y;
  await setBuildOutput(page, DISK.onAnotherSystem);
  await expect(disk(page)).toHaveCount(0);
  await expect.poll(async () => (await tab(page).boundingBox())!.y).toBeGreaterThan(top);
  expect(await places(page)).toEqual(before);
  await stopButton(port(page, 3000)).click();
  await expect(question(page)).toContainText("The session keeps working and may start it again. About 0.4 GB comes back.");
});

test("a clear pressed twice is one, goes on while something else is open, and its result is told once", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.somethingToClear });
  await expect(diskLine(page)).toHaveText("About 80 GB of build cache to clear");
  await guardOver(page);
  await diskAct(page).dblclick();
  await expect(diskAct(page)).toHaveAttribute("data-act", "stop");
  await openView(page, "worktrees");
  await openView(page, "resources");
  await expect(diskLine(page)).toHaveText("Clearing build cache");
  await expect(diskAct(page)).toHaveAttribute("data-act", "stop");
  await expect(disk(page).getByRole("status")).toHaveText("");

  // The minutes grow while the file's other tests run.
  const told = /^\d+ min ago · Cleared build cache, 78 GB more free$/;
  await setBuildOutput(page, DISK.endedAndMeasuring);
  await expect(diskLine(page)).toHaveText(told);
  await expect(disk(page).getByRole("status")).toHaveText(told);
  await setBuildOutput(page, DISK.endedWithMore);
  await expect(diskAct(page)).toHaveText(/^Clear 45 GB more/);
  await expect(disk(page).getByRole("status")).toHaveText(told);
  expect(await sentTo(page, "build_output_clear")).toEqual([{ ask: "offer", input: { repositoryPath: expect.any(String), step: "incremental" } }, { ask: "press", id: "build_output_clear-look", steps: expect.anything() }]);
  expect(await sentTo(page, "build_output_stop")).toEqual([]);

  // Opened again later, the line stands and nothing is said anew.
  await openView(page, "worktrees");
  await expect(tab(page)).toHaveCount(0);
  await openView(page, "resources");
  await expect(disk(page)).toHaveAttribute("data-line", "resultShort");
  await expect(disk(page).getByRole("status")).toHaveText("");
});

test("the keyboard alone clears and stops, and is never lost", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.somethingToClear });
  await expect(diskAct(page)).toBeVisible();
  await guardOver(page);
  await tab(page).focus();
  await expect.poll(async () => {
    await page.keyboard.press("Tab");
    return diskAct(page).evaluate((button) => button === document.activeElement);
  }).toBe(true);
  await page.keyboard.press("Enter");
  await expect(diskAct(page)).toHaveAttribute("data-act", "stop");
  await expect(diskAct(page)).toBeFocused();
  await guardOver(page);
  await page.keyboard.press("Enter");
  await expect(diskAct(page)).toHaveAttribute("aria-busy", "true");
  await expect(diskAct(page)).toBeFocused();

  await setBuildOutput(page, DISK.awaitingSpace);
  await expect(diskAct(page)).toHaveCount(0);
  await expect(disk(page)).toBeFocused();
  await setBuildOutput(page, DISK.endedWithMore);
  await expect(diskAct(page)).toHaveAttribute("data-act", "clearMore");
  await page.keyboard.press("Tab");
  await expect(diskAct(page)).toBeFocused();
});

test("the disk leads to Clean up, where an amount is picked, kept and switched off again", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.somethingToClear });
  await expect(page.getByTestId("monitor-disk-rule"), "the rule is set in Clean up").toHaveCount(0);
  await page.getByTestId("monitor-see-all").click();
  await expect(page.getByTestId("computer-disk-line")).toHaveText(/^About \d+ GB of build cache to clear$/);
  await page.getByTestId("computer-open-clean-up").click();
  await expect(page.getByTestId("computer-clean-up")).toBeVisible();
  const rule = page.getByTestId("monitor-disk-rule");
  const choice = page.getByTestId("monitor-disk-rule-select");
  await expect(rule).toContainText("Auto-clear build cache when space is low");
  await choice.click();
  const list = page.getByTestId("monitor-disk-rule-select-listbox");
  await expect(list).toContainText("without asking");
  await list.getByRole("option", { name: "Below 200 GB" }).click();
  await expect(choice).toHaveText("Below 200 GB");
  const views = page.getByTestId("computer-views").getByRole("tab");
  await views.nth(1).click();
  await expect(rule).toHaveCount(0);
  await views.last().click();
  await expect(rule).toHaveAttribute("data-keeps-free", "gb200");
  await choice.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(rule).toHaveAttribute("data-keeps-free", "off");
  await expect(choice).toBeFocused();
  const asked = (await sentTo(page, "build_output_rule_set")) as { ask: string; input?: { amount: string | null } }[];
  expect(asked.filter(({ ask }) => ask === "offer").map(({ input }) => input?.amount)).toEqual(["gb200", null]);
});

test("a disk that runs out is said in the bar while Work is open, and a press opens the panel", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.ruleRunsOut });
  const short = page.getByTestId("work-disk");
  await openView(page, "worktrees");
  await expect(short).toHaveText("61 GB left on disk");
  await short.click();
  await expect(page.getByTestId("monitor-disk-free")).toHaveAttribute("data-tone", "low");
  await setBuildOutput(page, DISK.ruleChecked);
  await openView(page, "worktrees");
  await expect(short).toHaveCount(0);
});

test("a hidden page does not ask for the disk, and asks again once it is shown", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.measuring });
  await expect.poll(() => diskAsks(page)).toBeGreaterThan(1);
  await setHidden(page, true);
  // measurement window: a page that still asked each second would ask twice in it.
  await page.waitForTimeout(500);
  const before = await diskAsks(page);
  await page.waitForTimeout(2200); // measurement window: as above
  expect(await diskAsks(page)).toBe(before);
  await setHidden(page, false);
  await expect.poll(() => diskAsks(page)).toBeGreaterThan(before);
});

test("with nothing left to clear, the button opens the cleanup of merged worktrees", async ({ page }) => {
  await openResources(page, CALM, { buildOutput: DISK.nothingToClear });
  await expect(page.getByTestId("monitor-disk-note")).toHaveText("All in use or just used. Your code and finished apps stay.");
  await setRows(page, [row("feat/one", { mainCheckout: true }), row("feat/two", { standing: "merged", ahead: 0 })]);
  await expect(diskAct(page)).toHaveText("Clean up 1 merged", NEXT_SAMPLE);
  await guardOver(page);
  await diskAct(page).click();
  await expect(page.getByTestId("work-status-cleanup-dialog")).toBeVisible();
});

test("where clearing is not offered there is no block", async ({ page }) => {
  await openResources(page, CALM);
  await expect(disk(page)).toHaveCount(0);
});
