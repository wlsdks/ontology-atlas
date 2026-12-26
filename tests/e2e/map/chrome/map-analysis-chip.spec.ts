import { expect, test, type Page } from "@playwright/test";

import { FIXTURE_VAULT } from "../../fixture-vault";
import { FRAME_INTERVAL_BUDGET_MS, PERF_BARS } from "../../motion-sampler";
import { installDesktopRailRuntime, readDesktopFile, writeDesktopFile } from "../../desktop-rail-arrival-harness";
import { openMapOnApp } from "../open-map-on-app";
import { waitForAnimationsDone, waitForBoxStill } from "../../settle";
import { MAP_CHAT_DOOR } from "../../map-chat-door";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * The map analysis chip reads the project note's `Not mapped yet` line and
 * `.ontology-atlas/map-analysis.jsonl`. Each row of the spec's States table
 * (`docs/specs/2026-11-24-map-analysis-record.md`) is proven in `map-analysis-chip.test.ts`, and a
 * label that never blinks as lines arrive in `use-map-analysis-chip.test.tsx`; here a person opens
 * the panel, watches the count move, and the fact in the legend covers no control.
 */

const DAY_MS = 24 * 60 * 60_000;
const RECORD_PATH = ".ontology-atlas/map-analysis.jsonl";

function withLine(uncovered: number, total = 100): string {
  return `${FIXTURE_VAULT["storefront.md"]}\n## Uncertainty\n\n- Not mapped yet: 3 of 9 areas, ${uncovered} of ${total} abilities.\n`;
}

interface PlantedAnalysis {
  number: number;
  agoMs: number;
  offMap?: number | null;
  total?: number;
}

/** One line per analysis; `{{NOW-<ms>}}` resolves when the folder is served. */
function record(...analyses: PlantedAnalysis[]): string {
  return analyses
    .map(({ number, agoMs, offMap = 38, total = 100 }) =>
      JSON.stringify({
        v: 1,
        analysis: `analysis-${number}`,
        number,
        session: `session-${number}`,
        origin: "session",
        startedAt: `{{NOW-${agoMs + 60_000}}}`,
        at: `{{NOW-${agoMs}}}`,
        agent: "claude-code",
        sourceCommit: null,
        sourceDirty: null,
        abilities: offMap === null ? null : { total, offMap },
        areas: offMap === null ? null : { total: 9, notMapped: 3 },
        concepts: { added: 4, changed: 1, removed: 0 },
      }),
    )
    .join("\n")
    .concat("\n");
}

/** `{{NOW-<ms>}}` becomes an ISO timestamp that many milliseconds ago, read when the folder is served. */
const resolveNowTokens = (body: string) =>
  body.replace(/\{\{NOW-(\d+)\}\}/g, (_match, ms: string) => new Date(Date.now() - Number(ms)).toISOString());

async function openPlantedFolder(page: Page, files: Record<string, string>, size = { width: 1512, height: 900 }) {
  await page.setViewportSize(size);
  const served = Object.fromEntries(Object.entries(files).map(([path, body]) => [path, resolveNowTokens(body)]));
  await installDesktopRailRuntime(page, served);
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
}

const chip = (page: Page) => page.getByTestId("map-analysis-chip");
const trigger = (page: Page) => page.getByTestId("map-analysis-chip-trigger");
const panel = (page: Page) => page.getByTestId("map-analysis-panel");

test.describe("the map analysis chip", () => {
  test.setTimeout(120_000);

  /**
   * Whether anything covers the chip or a control is painted over it. A control counts by the part
   * its clipping ancestors leave painted: the closed agent dock keeps its controls mounted in a
   * zero-width column, where its box reaches over the map but nothing of it is drawn.
   */
  const coverage = (page: Page) =>
    page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-testid="map-analysis-chip"]')!;
      const box = root.querySelector("button")!.getBoundingClientRect();
      const points = [
        [box.left + 2, box.top + 2],
        [box.right - 2, box.top + 2],
        [box.left + 2, box.bottom - 2],
        [box.right - 2, box.bottom - 2],
        [box.left + box.width / 2, box.top + box.height / 2],
      ];
      const hidden = points.filter(([x, y]) => !root.contains(document.elementFromPoint(x!, y!))).map(([x, y]) => `${Math.round(x!)},${Math.round(y!)}`);
      const painted = (control: Element) => {
        const own = control.getBoundingClientRect();
        let [left, top, right, bottom] = [own.left, own.top, own.right, own.bottom];
        for (let clip = control.parentElement; clip; clip = clip.parentElement) {
          const style = getComputedStyle(clip);
          if (style.overflowX === "visible" && style.overflowY === "visible") continue;
          const edge = clip.getBoundingClientRect();
          [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
        }
        return { left, top, right, bottom };
      };
      const overlapping = [...document.querySelectorAll<HTMLElement>("button, a[href], input")]
        .filter((control) => !root.contains(control) && control.checkVisibility())
        .filter((control) => {
          const other = painted(control);
          return other.left < other.right && other.top < other.bottom && other.left < box.right && other.right > box.left && other.top < box.bottom && other.bottom > box.top;
        })
        .map((control) => control.getAttribute("data-testid") ?? control.getAttribute("aria-label") ?? control.tagName);
      return { hidden, overlapping };
    });

  /**
   * One planted folder walks the chip in turn: reading and toggling at rest, then the note's line
   * changing on disk, then the smallest and a wide window with the dock open. The smallest window
   * and a wide one stand for every width between them.
   */
  test("reads, toggles, moves the share when the note changes, and overlaps no control", async ({ page }) => {
    const analyses = Array.from({ length: 7 }, (_, index) => ({ number: index + 1, agoMs: (10 - index) * DAY_MS }));
    analyses[6] = { number: 7, agoMs: 4 * DAY_MS };
    await openPlantedFolder(page, { "storefront.md": withLine(38), [RECORD_PATH]: record(...analyses) });
    await test.step("reads share, analysis and days since, and toggles its panel while it stays pressed", async () => {
      await expect(chip(page)).toHaveAttribute("data-pill", "full");
      await expect(trigger(page)).toContainText(/62\s*\/ 100/);
      await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
      await page.mouse.move(0, 0);
      await waitForAnimationsDone(chip(page));
      // The fact is a segment of the legend: its open look is the segment's active surface.
      const surfaceOf = () => trigger(page).evaluate((button) => `${getComputedStyle(button).color} ${getComputedStyle(button).backgroundColor}`);
      const resting = await surfaceOf();

      await trigger(page).click();
      await expect(trigger(page)).toHaveAttribute("aria-expanded", "true");
      await page.mouse.move(0, 0);
      await expect.poll(surfaceOf, { message: "the fact does not keep its open look while its panel is open" }).not.toBe(resting);
      await expect(page.getByTestId("map-analysis-share")).toContainText("62");
      await expect(page.getByTestId("map-analysis-what-counts")).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("map-analysis-counted")).toBeVisible();
      await expect(page.getByTestId("map-analysis-row")).toHaveCount(5);
      await expect(page.getByTestId("map-analysis-earlier")).toBeVisible();
      await expect(page.getByTestId("map-analysis-map-rest"), "the app names where an analysis starts").toBeVisible();

      await trigger(page).click();
      await expect(trigger(page), "a second press does not close the panel").toHaveAttribute("aria-expanded", "false");
      await trigger(page).click();
      await expect(panel(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(trigger(page), "Escape does not close the panel").toHaveAttribute("aria-expanded", "false");
      await expect(trigger(page)).toBeFocused();
    });
    await test.step("moves the share from the value last drawn when the note's line changes", async () => {
      await expect(trigger(page)).toContainText(/62\s*\//);
      await waitForAnimationsDone(chip(page));

      await page.evaluate(() => {
        const percentOf = () => Number(/(\d+)\s*\//.exec(document.querySelector('[data-testid="map-analysis-chip-trigger"]')?.textContent ?? "")?.[1]);
        const samples: Array<{ at: number; percent: number }> = [];
        const sample = (at: number) => {
          samples.push({ at, percent: percentOf() });
          if (samples.at(-1)?.percent !== 90 || samples.length < 3) requestAnimationFrame(sample);
        };
        (window as unknown as { __shareSamples: typeof samples }).__shareSamples = samples;
        requestAnimationFrame(sample);
      });
      const note = (await readDesktopFile(page, "storefront.md"))!;
      await writeDesktopFile(page, "storefront.md", note.replace("38 of 100 abilities", "10 of 100 abilities"));
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));

      await expect(trigger(page)).toContainText(/90\s*\//, { timeout: 30_000 });
      const samples = await page.evaluate(() => (window as unknown as { __shareSamples: Array<{ at: number; percent: number }> }).__shareSamples);
      const moving = samples.filter((entry, index) => index > 0 && entry.percent !== samples[index - 1]!.percent);
      const percents = samples.map((entry) => entry.percent);
      expect(percents.every((percent, index) => index === 0 || percent >= percents[index - 1]!), `the share went back: ${percents.join(",")}`).toBe(true);
      expect(percents.some((percent) => percent > 62 && percent < 90), "the share jumped to its new value").toBe(true);
      const firstMove = samples.findIndex((entry) => entry.percent !== 62);
      const intervals = samples.slice(Math.max(1, firstMove)).map((entry, index, list) => (index === 0 ? 0 : entry.at - list[index - 1]!.at));
      console.log(`[map-analysis-chip] ${JSON.stringify({ changes: moving.length, maxIntervalMs: Math.round(Math.max(...intervals)) })}`);
      if (PERF_BARS) expect(Math.max(...intervals), "a frame interval while the share moved").toBeLessThanOrEqual(FRAME_INTERVAL_BUDGET_MS);
    });
    await test.step("overlaps no control at the smallest and a wide window, nor beside the open agent dock", async () => {
      for (const size of [
        { width: 1920, height: 1080 },
        { width: 1040, height: 720 },
      ]) {
        await page.setViewportSize(size);
        await expect(chip(page)).toBeAttached();
        await waitForBoxStill(chip(page));
        await waitForAnimationsDone(chip(page));
        // Where it has no room the fact steps out whole (into the folder popover), never clipped.
        if ((await page.getByTestId("map-legend").getAttribute("data-coverage-shown")) !== "true") continue;
        await expect(trigger(page)).toBeVisible();
        const covered = await coverage(page);
        expect(covered.hidden, `another surface covers the chip at ${size.width}x${size.height}`).toEqual([]);
        expect(covered.overlapping, `the chip overlaps a control at ${size.width}x${size.height}`).toEqual([]);
      }

      await page.getByTestId(MAP_CHAT_DOOR).click();
      const dock = page.getByTestId("vault-agent-panel");
      await expect(dock).toHaveAttribute("data-agent-panel-state", "open");
      await waitForBoxStill(dock);
      await waitForAnimationsDone(chip(page));
      if ((await page.getByTestId("map-legend").getAttribute("data-coverage-shown")) === "true") {
        const covered = await coverage(page);
        expect(covered.hidden, "another surface covers the chip").toEqual([]);
        expect(covered.overlapping, "the chip overlaps a control").toEqual([]);
      }
    });
  });
});
