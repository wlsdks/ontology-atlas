import { expect, test, type Page } from "@playwright/test";

import { failedLoad, loadAt, openTimeline, passTime } from "./monitor-timeline-fixture";
import { failOnConsoleNoise, openView, setHidden, setLoad } from "./work-status-bridge";

/**
 * The chart of this computer with the bridge stubbed: criterion 6 of `docs/specs/2026-12-22-work-monitor.md`.
 * What is drawn from which sample, the scale, the peaks, the bands and the commits are proven beside
 * their functions in `src/views/this-computer/ui/chart`; here the page draws them on a running clock.
 */

const plate = (page: Page) => page.getByTestId("timeline-peak");
const high = (page: Page) => plate(page).filter({ hasText: "High" });
const crosshair = (page: Page) => page.getByTestId("timeline-crosshair");
const card = (page: Page) => page.getByTestId("timeline-card");
const watch = (page: Page) => page.getByTestId("timeline-watch");

/** Whether the painted line, near white over the panel, passes at each time, given in seconds before the end of the plot. */
const lineAt = (page: Page, minutes: number, agosS: readonly number[]) =>
  page.evaluate(({ spanS, agos }) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="timeline-canvas"]')!;
    const slider = document.querySelector('[data-testid="timeline-crosshair"]')!.getBoundingClientRect();
    const box = canvas.getBoundingClientRect();
    const scale = canvas.width / box.width;
    const lanes = document.querySelector('[data-testid="timeline-plot"] h3')!.getBoundingClientRect();
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const pixels = copy.getContext("2d", { willReadFrequently: true })!;
    pixels.drawImage(canvas, 0, 0);
    return agos.map((agoS) => {
      const x = Math.round((slider.left - box.left + slider.width * (1 - agoS / spanS)) * scale);
      const { data } = pixels.getImageData(x, 0, 1, Math.round((lanes.top - box.top) * scale));
      for (let at = 0; at < data.length; at += 4) if (data[at + 3]! > 200 && Math.min(data[at]!, data[at + 1]!, data[at + 2]!) > 225) return true;
      return false;
    });
  }, { spanS: minutes * 60, agos: agosS });

test.describe("The chart of this computer", () => {
  failOnConsoleNoise();

  test("gives a record of seconds one minute, and says that it goes on by itself", async ({ page }) => {
    await openTimeline(page, { recordedS: 10 });
    await expect(page.getByTestId("timeline-plot")).toContainText("A new point comes every 5 seconds.");
    await expect(plate(page), "no peak of a few moments").toHaveCount(0);
    expect(await lineAt(page, 1, [50, 30, 5])).toEqual([false, false, true]);
  });

  test("begins the time at its first reading, and leaves the time before it empty once a longer span is chosen", async ({ page }) => {
    await openTimeline(page, { recordedS: 100 });
    await expect(page.getByTestId("timeline-plot")).not.toContainText("Recorded from");
    expect(await lineAt(page, 100 / 60, [96, 50, 4])).toEqual([true, true, true]);
    await expect(page.getByTestId("timeline-span").getByRole("radio", { checked: true })).toHaveText("5 min");
    await page.getByTestId("timeline-span").getByRole("radio", { name: "15 min" }).click();
    await expect(page.getByTestId("timeline-plot")).toContainText("Recorded from 09:3");
    expect(await lineAt(page, 15, [280, 160, 130, 80, 20])).toEqual([false, false, false, true, true]);
  });

  test("breaks the line at a failed sample and while the page was hidden, and says so", async ({ page }) => {
    await openTimeline(page, { hidden: [420, 290], loadOf: (agoS) => (agoS === 600 ? failedLoad : loadAt(agoS)) });
    await expect(page.getByTestId("timeline-plot")).toContainText("Not recorded while this screen was closed");
    expect(await lineAt(page, 15, [700, 610, 600, 590, 430, 400, 350, 300, 280, 100])).toEqual([true, true, false, true, true, false, false, false, true, true]);
  });

  test("keeps the figures dim once a read fails, and draws nothing for that time", async ({ page }) => {
    await openTimeline(page, { recordedS: 120 });
    await expect(page.getByTestId("timeline-now")).toHaveText("14.4");
    await setLoad(page, failedLoad);
    await page.clock.runFor(5_000);
    await expect(page.getByTestId("timeline-chart")).toContainText("Atlas could not read this computer's load");
    await expect(page.getByTestId("timeline-now")).toHaveCount(0);
    await expect(high(page)).toBeVisible();
  });

  test("names both sessions that held the high, and gives the same values as a table", async ({ page }) => {
    await openTimeline(page);
    await expect(high(page)).toContainText("High 16.4");
    await expect(high(page)).toContainText("7.8");
    await expect(high(page)).toContainText("7.7");
    await expect(high(page).locator("[data-session-number]")).toHaveText(["2", "1"]);
    await expect(high(page)).not.toContainText(/because|caused|by/i);
    await expect(watch(page).first()).toContainText("14.4");

    await crosshair(page).focus();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowLeft");
    await expect(card(page)).toContainText("16");
    await page.keyboard.press("Escape");

    await page.getByRole("tab", { name: "Table" }).click();
    const newest = page.getByTestId("timeline-table").locator("tbody tr").first().locator("td");
    await expect(newest.nth(0)).toHaveText("09:33");
    await expect(newest.nth(1)).toHaveText("16.4");
    await expect(page.getByTestId("timeline-table").locator("tbody tr")).toHaveCount(15);
    await openView(page, "chart");
    await expect(high(page)).toBeVisible();
  });

  test("holds time still under the crosshair, moves it by keys, and lets it go on Escape", async ({ page }) => {
    await openTimeline(page, { recordedS: 400 });
    await crosshair(page).hover({ position: { x: 700, y: 200 } });
    await expect(card(page)).toBeVisible();
    const held = await page.getByTestId("timeline-crosshair-time").textContent();
    const times = await page.getByTestId("timeline-time").allTextContents();
    await passTime(page, 60, 0);
    expect(await page.getByTestId("timeline-crosshair-time").textContent()).toBe(held);
    expect(await page.getByTestId("timeline-time").allTextContents()).toEqual(times);

    await page.mouse.move(2, 890);
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByTestId("timeline-time").last()).toHaveText("09:34");

    await crosshair(page).focus();
    await page.keyboard.press("End");
    const end = await crosshair(page).getAttribute("aria-valuetext");
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(crosshair(page)).toHaveAttribute("aria-valuetext", /^09:33:\d\d · \d+\.\d cores$/);
    expect(await crosshair(page).getAttribute("aria-valuetext")).not.toBe(end);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await expect(crosshair(page)).toBeFocused();
  });

  test("a press on a peak holds the crosshair there, and a session on it opens its own chart at that moment and span", async ({ page }) => {
    await openTimeline(page);
    await page.getByRole("radio", { name: "5 min", exact: true }).click();
    const entries = await page.evaluate(() => window.history.length);
    const time = (await high(page).getByRole("button").first().getAttribute("aria-label"))!.split(" · ")[1]!;
    await high(page).getByRole("button").first().press("Enter");
    await expect(page.getByTestId("timeline-crosshair-time")).toHaveText(time);
    await expect(crosshair(page)).toBeFocused();
    await page.keyboard.press("Escape");

    await high(page).getByRole("button", { name: "A long session name" }).click();
    await expect(page.locator("[data-testid=timeline-watch][aria-current=true]")).toContainText("A long session name");
    await expect(page.getByTestId("timeline-crosshair-time")).toHaveText(time);
    await expect(page).toHaveURL(/view=chart&unit=cpu&span=5&session=k2&at=\d+/);
    expect(await page.evaluate(() => window.history.length), "choosing within a tab adds no step to Back").toBe(entries);
  });

  test("shows a session's own steps, failures and commands beside its chart", async ({ page }) => {
    await openTimeline(page, { width: 1512 });
    await watch(page).nth(1).click();
    await expect(page.getByTestId("timeline-steps").getByRole("listitem").first()).toContainText("pnpm messages:build");
    await expect(page.getByTestId("timeline-failure")).toHaveCount(3);
    await expect(page.getByTestId("timeline-band").filter({ hasText: "cargo test" })).toBeVisible();
    await expect(page.getByTestId("timeline-now")).toHaveText("6.8");
    // The plot ends where the steps begin.
    const [plot, steps] = await Promise.all([page.getByTestId("timeline-canvas").boundingBox(), page.getByTestId("timeline-steps").boundingBox()]);
    expect(Math.round(plot!.x + plot!.width)).toBe(Math.round(steps!.x));
  });

  test("with the load switched off keeps the tool uses, and turns it on where it says so", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.loadRead", "off"));
    await openTimeline(page, { recordedS: 60 });
    await expect(page.getByTestId("timeline-off")).toBeVisible();
    await expect(page.getByTestId("timeline-chart")).toContainText("Tool uses");
    await expect(page.getByTestId("timeline-now")).toHaveCount(0);
    await expect(plate(page)).toHaveCount(0);
    const heights = await watch(page).evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    expect(heights).toEqual(Array(6).fill(64));
    await page.getByTestId("timeline-off").getByRole("button").click();
    await passTime(page, 5, 0);
    await expect(page.getByTestId("timeline-now")).toHaveText("14.4");
  });

  test("keeps the record through a visit to Work and a hide shorter than its span", async ({ page }) => {
    await openTimeline(page, { recordedS: 200 });
    await openView(page, "worktrees");
    await page.clock.runFor(10_000);
    await openView(page, "chart");
    await page.clock.runFor(10_000);
    await expect(high(page)).toBeVisible();
    expect(await lineAt(page, 5, [150, 60, 5])).toEqual([true, true, true]);
    await setHidden(page, true);
    await page.clock.runFor(60_000);
    await setHidden(page, false);
    await page.clock.runFor(11_000);
    expect(await lineAt(page, 5, [150, 40, 20])).toEqual([true, false, false]);
  });
});
