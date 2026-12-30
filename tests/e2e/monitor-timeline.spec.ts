import { expect, test, type Page } from "@playwright/test";

import { ON_A_MAC } from "./browsers-of-each-system";
import { TWELVE } from "./monitor-sessions-fixture";
import { failedLoad, loadAt, openTimeline, passTime } from "./monitor-timeline-fixture";
import { failOnConsoleNoise, openView, setHidden, setLoad } from "./work-status-bridge";

/**
 * The chart of this computer and the lanes under it, with the bridge stubbed.
 * What is drawn from which sample, the scale, the high, the blocks and the commits are proven beside
 * their functions in `src/views/this-computer/model`; here the page draws them on a running clock.
 */

const chart = (page: Page) => page.getByTestId("timeline-chart");
const high = (page: Page) => page.getByTestId("timeline-high");
const crosshair = (page: Page) => page.getByTestId("timeline-crosshair");
const card = (page: Page) => page.getByTestId("timeline-card");
const lanes = (page: Page) => page.getByTestId("computer-lane");

/** Whether anything is drawn at each time, given in seconds before the end of the chart. */
const drawnAt = (page: Page, minutes: number, agosS: readonly number[]) =>
  page.evaluate(({ spanS, agos }) => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="timeline-canvas"]')!;
    const slider = document.querySelector('[data-testid="timeline-crosshair"]')!.getBoundingClientRect();
    const box = canvas.getBoundingClientRect();
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const pixels = copy.getContext("2d", { willReadFrequently: true })!;
    pixels.drawImage(canvas, 0, 0);
    return agos.map((agoS) => {
      const x = Math.round(((slider.left - box.left + slider.width * (1 - agoS / spanS)) * canvas.width) / box.width);
      return pixels.getImageData(x, 0, 1, canvas.height).data.some((value, at) => at % 4 === 3 && value > 0);
    });
  }, { spanS: minutes * 60, agos: agosS });

test.describe("The chart of this computer", () => {
  // Atlas reads the load on macOS alone.
  test.use({ userAgent: ON_A_MAC });
  failOnConsoleNoise();

  test("keeps the span while the record is short, and says when it began", async ({ page }) => {
    await openTimeline(page, { recordedS: 100 });
    await expect(chart(page)).toContainText("Recorded from 09:3");
    expect(await drawnAt(page, 15, [280, 160, 130, 80, 20])).toEqual([false, false, false, true, true]);
    await page.getByTestId("timeline-span").getByRole("radio", { name: "5 min", exact: true }).click();
    await expect.poll(() => drawnAt(page, 5, [280, 160, 80, 20])).toEqual([false, false, true, true]);
  });

  test("leaves a failed sample and the time the page was hidden empty, and says so", async ({ page }) => {
    await openTimeline(page, { width: 1920, height: 1050, hidden: [560, 290], loadOf: (agoS) => (agoS === 600 ? failedLoad : loadAt(agoS)) });
    await expect(chart(page)).toContainText("Not recorded while this screen was closed");
    expect(await drawnAt(page, 15, [700, 610, 600, 590, 570, 540, 400, 300, 280, 100])).toEqual([true, true, false, true, true, false, false, false, true, true]);
  });

  test("keeps the figures once a read fails, and says that it failed", async ({ page }) => {
    await openTimeline(page, { recordedS: 120 });
    const cores = page.getByTestId("computer-bar-cores");
    await expect(cores).toContainText("14.4");
    await setLoad(page, failedLoad);
    await page.clock.runFor(5_000);
    await expect(page.getByTestId("computer-overview").getByRole("status")).toContainText("Atlas could not read this computer's load");
    await expect(cores).toContainText("14.4");
    await expect(high(page)).toBeVisible();
  });

  test("leads the high to the lane of the session that held most, and tells it beside the list", async ({ page }) => {
    await openTimeline(page, { width: 1728, height: 1085, loadOf: (agoS) => loadAt(agoS === 600 ? 10 : Math.max(agoS, 20)) });
    await expect(high(page)).toHaveText("High 16.4 cores");
    const [line, lane] = await Promise.all([page.getByTestId("computer-high-line").boundingBox(), lanes(page).nth(1).boundingBox()]);
    expect(Math.abs(line!.y + line!.height - lane!.y), "ends at the top of its lane").toBeLessThanOrEqual(4);
  });

  test("ends the line of a high beside now at the foot of the chart, and tells the high beside the list", async ({ page }) => {
    await openTimeline(page, { width: 1728, height: 1085 });
    const [line, canvas] = await Promise.all([page.getByTestId("computer-high-line").boundingBox(), page.getByTestId("timeline-canvas").boundingBox()]);
    expect(Math.abs(line!.y + line!.height - canvas!.y - canvas!.height)).toBeLessThanOrEqual(1);
    const event = page.getByTestId("computer-happened").getByRole("button").filter({ hasText: "CPU high 16.4 cores" });
    await expect(event).toContainText("No. 2: Tests");
    await event.click();
    await expect(card(page)).toContainText("16.4");
    await expect(card(page).locator("[data-session-number]")).toHaveText(["2", "1"]);
  });

  test("holds time still under the crosshair, moves it by keys, and lets it go on Escape", async ({ page }) => {
    await openTimeline(page, { recordedS: 400 });
    await crosshair(page).hover({ position: { x: 300, y: 80 } });
    await expect(card(page)).toBeVisible();
    const held = await card(page).textContent();
    const times = await page.getByTestId("timeline-time").allTextContents();
    const drawn = await lanes(page).first().innerHTML();
    await passTime(page, 60, 0);
    expect(await card(page).textContent()).toBe(held);
    expect(await page.getByTestId("timeline-time").allTextContents()).toEqual(times);
    expect(await lanes(page).first().innerHTML(), "a lane keeps the time of the chart").toBe(drawn);

    await page.mouse.move(2, 890);
    await expect(card(page)).toHaveCount(0);

    await crosshair(page).focus();
    await page.keyboard.press("End");
    const end = await crosshair(page).getAttribute("aria-valuetext");
    await page.keyboard.press("Shift+ArrowLeft");
    await expect(crosshair(page)).toHaveAttribute("aria-valuetext", /^09:3\d:\d\d · \d+\.\d cores( · .+ \d+\.\d)+/);
    expect(await crosshair(page).getAttribute("aria-valuetext")).not.toBe(end);
    await page.keyboard.press("Escape");
    await expect(card(page)).toHaveCount(0);
    await expect(crosshair(page)).toBeFocused();
  });

  test("a press on a block opens its session at that moment and span", async ({ page }) => {
    await openTimeline(page, { width: 1728, height: 1085 });
    await page.getByRole("radio", { name: "5 min", exact: true }).click();
    const entries = await page.evaluate(() => window.history.length);
    await lanes(page).nth(1).getByTestId("computer-lane-block").last().click();
    await expect(page.getByTestId("computer-did")).toContainText("pnpm checks:changed");
    await expect(card(page)).toBeVisible();
    await expect(page).toHaveURL(/unit=cpu&span=5&session=k2&at=\d+/);
    expect(await page.evaluate(() => window.history.length), "choosing within a view adds no step to Back").toBe(entries);
    await page.keyboard.press("Escape");
    await expect(page, "a moment let go leaves the address").not.toHaveURL(/at=/);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("computer-did")).toHaveCount(0);
  });

  test("the address of the chart opens this view with its session, unit, span and moment", async ({ page }) => {
    await openTimeline(page);
    const at = await page.evaluate(() => Date.now() - 120_000);
    await page.evaluate((search) => { window.history.pushState({}, "", `${window.location.pathname}${search}`); window.dispatchEvent(new PopStateEvent("popstate")); }, `?view=chart&unit=memory&span=5&session=k1&at=${at}`);
    await expect(page.getByTestId("computer-views").getByRole("tab", { selected: true })).toHaveText("At a glance");
    await expect(page.getByTestId("timeline-unit").getByRole("radio", { checked: true })).toHaveText("Memory");
    await expect(page.getByTestId("timeline-span").getByRole("radio", { checked: true })).toHaveText("5 min");
    await expect(page.getByTestId("computer-did")).toBeVisible();
    await expect(card(page)).toBeVisible();
  });

  test("with the load switched off keeps the lanes, and turns it on where it says so", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("atlas.workStatus.loadRead", "off"));
    await page.addInitScript(() => sessionStorage.clear());
    await openTimeline(page, { recordedS: 60 });
    await expect(page.getByTestId("computer-off")).toBeVisible();
    await expect(chart(page)).toHaveCount(0);
    await expect(lanes(page).first().getByTestId("computer-lane-block").first()).toBeVisible();
    await expect(page.getByTestId("computer-figure")).toHaveCount(0);
    await page.getByTestId("computer-off").getByRole("button").click();
    await passTime(page, 5, 0);
    await expect(page.getByTestId("computer-bar-cores")).toContainText("14.4");
  });

  test("keeps the record through a visit to Work and a hide shorter than its span", async ({ page }) => {
    await openTimeline(page, { recordedS: 200 });
    await openView(page, "worktrees");
    await page.clock.runFor(10_000);
    await openView(page, "chart");
    await page.clock.runFor(10_000);
    await expect(high(page)).toBeVisible();
    expect(await drawnAt(page, 15, [150, 50, 5])).toEqual([true, true, true]);
    await setHidden(page, true);
    await page.clock.runFor(60_000);
    await setHidden(page, false);
    await page.clock.runFor(11_000);
    expect(await drawnAt(page, 15, [150, 40, 20])).toEqual([true, false, false]);
  });

  test("paints nothing at rest and once for a reading, with twelve sessions", async ({ page }) => {
    await openTimeline(page, { samples: TWELVE, recordedS: 300, width: 1728, height: 1085 });
    await page.evaluate(() => {
      const counted = window as unknown as { painted: number; changed: number };
      counted.painted = 0;
      counted.changed = 0;
      const { clearRect } = CanvasRenderingContext2D.prototype;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) { counted.painted += 1; clearRect.apply(this, args); };
      new MutationObserver((records) => { counted.changed += records.length; }).observe(document.querySelector('[data-testid="computer-overview"]')!, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const counts = () => page.evaluate(() => { const { painted, changed } = window as unknown as { painted: number; changed: number }; return { painted, changed }; });
    await page.clock.runFor(900);
    expect(await counts()).toEqual({ painted: 0, changed: 0 });
    await setLoad(page, loadAt(5, TWELVE));
    await page.clock.runFor(5_000);
    expect((await counts()).painted).toBeLessThanOrEqual(1);
  });
});
