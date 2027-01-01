import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault, NATIVE_LATENCY_MS } from "../desktop-rail-arrival-harness";
import { visitInApp } from "../navigate-in-app";

/** A step through the history changes the screen as a menu press does: no frame without a screen in it. */

interface Frame {
  /** The screens with a heading in the pane, and the one held over the map until it has drawn. */
  pane: string | null;
  held: string | null;
  cover: boolean;
  map: boolean;
  drawn: boolean;
  opacity: number;
  phase: string | null;
}

/** The frame before the step and every one after it, until the next screen has stood still for some. */
function framesOf(page: Page, step: "back" | "forward" | { press: string }): Promise<Frame[]> {
  return page.evaluate(
    (direction) =>
      new Promise<Frame[]>((resolve) => {
        const out: Frame[] = [];
        const from = location.pathname;
        let still = 0;
        const tick = () => {
          const pane = document.querySelector("[data-app-shell-pane]")!;
          const canvas = pane.querySelector<HTMLCanvasElement>('canvas[data-surface-role="map-canvas"]');
          const cover = document.querySelector('[data-testid="map-navigation-wait"]');
          const phase = document.documentElement.getAttribute("data-route-crossfade");
          out.push({
            pane: pane.querySelector("h1")?.textContent ?? null,
            held: document.querySelector('[data-testid="map-navigation-kept"] h1')?.textContent ?? null,
            cover: cover !== null,
            map: pane.querySelector('[data-testid="topology-map-surface"]') !== null,
            drawn: canvas !== null,
            opacity: Number(getComputedStyle(pane).opacity),
            phase,
          });
          still = location.pathname !== from && phase === null && cover === null && !pane.hasAttribute("inert") ? still + 1 : 0;
          if (still > 20) resolve(out);
          else requestAnimationFrame(tick);
        };
        tick();
        if (typeof direction === "string") history[direction]();
        else document.querySelector<HTMLElement>(direction.press)!.click();
      }),
    step,
  );
}

const railTo = (page: Page, destination: string) => page.getByTestId(`app-nav-rail-item-${destination}`).click();
const workHeading = (page: Page) => page.getByRole("heading", { name: "Work", exact: true });

test("Back to the map holds the screen being left until the map has drawn, twice", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  for (let round = 0; round < 2; round += 1) {
    if (round === 0) await railTo(page, "workStatus");
    else await page.goForward();
    await expect(workHeading(page)).toBeVisible();
    await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);

    const frames = await framesOf(page, "back");
    const arrival = frames.findIndex((frame) => frame.map);
    expect(arrival, "the map never arrived").toBeGreaterThan(-1);
    expect(frames.filter((frame) => frame.map && !frame.drawn && frame.held !== "Work"), "the map's empty ground was seen").toEqual([]);
    expect(frames[arrival]!.held, "the screen being left went before the map had drawn").toBe("Work");
    await expect(page.locator("[data-app-shell-pane]")).not.toHaveAttribute("inert");
  }
});

test("a link onto the map holds the screen it stands on until the map has drawn", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await visitInApp(page, "/en/docs/?slug=capabilities/checkout");
  await page.getByRole("link", { name: "Back to the map" }).waitFor();
  await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);
  const frames = await framesOf(page, { press: '[data-app-shell-pane] a[href*="/topology/"]' });
  expect(frames.some((frame) => frame.map), "the map never arrived").toBe(true);
  expect(frames.filter((frame) => frame.map && !frame.drawn && !frame.cover), "the map's empty ground was seen").toEqual([]);
});

test("Back and Forward between two pages brighten the next one from its first frame", async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await railTo(page, "workStatus");
  await expect(workHeading(page)).toBeVisible();
  await railTo(page, "architecture");
  await expect(workHeading(page)).toHaveCount(0);
  await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);

  for (const step of ["back", "forward", "back"] as const) {
    const frames = await framesOf(page, step);
    const left = frames[0]!.pane;
    const arrival = frames.findIndex((frame) => frame.pane !== left);
    expect(arrival, `${step}: the next screen never came`).toBeGreaterThan(-1);
    expect(frames[arrival]!.phase, `${step}: the next screen was cut in`).toBe("arriving");
    expect(frames[arrival]!.opacity).toBeGreaterThan(0);
    expect(frames[arrival]!.opacity).toBeLessThan(1);
    expect(frames.slice(0, arrival).filter((frame) => frame.opacity < 1), `${step}: the screen being left faded`).toEqual([]);
    expect(frames.at(-1)!.opacity).toBe(1);
  }
});
