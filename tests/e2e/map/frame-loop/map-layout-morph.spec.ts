import { expect, test, type Page } from "@playwright/test";

import type { MorphProbe } from "../../../helpers/map-motion/view-switch-judge";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { waitForAnimationsDone, waitForMapSettled } from "../../settle";
import { openMapOnApp } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";

/**
 * The motion of the switch between Flat and Hex, its waits and its interruptions are played on the
 * simulated clock (`src/views/home/ui/map-surfaces/map-view-switch.test.tsx`). Only a browser can say
 * what the two renderers and the overlay above them put on screen, so one journey there and back
 * weighs the light of every composited frame.
 */

type View = "flat" | "hex";
interface Frame {
  phase: string | null;
  ink: number;
  incoming: string | null;
}
type SamplerWindow = Window & { __frames: Frame[]; __atlasMapMorph: MorphProbe; __atlasMap: { camera: () => { x: number; y: number; scale: number } } };

/**
 * The share of the dimmer view's light a frame may fall to before the map reads as blank. Midway only
 * the concepts are drawn, without names or lines, so that two maps never stand at once: measured,
 * 0.44 of it at the least.
 */
const INK_FLOOR = 0.35;

/** After every drawn frame, records the light above the ground of all the map's canvases as composited, and the view under the overlay. */
async function installSampler(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as SamplerWindow;
    w.__frames = [];
    const scratch = document.createElement("canvas");
    const sctx = scratch.getContext("2d", { willReadFrequently: true })!;
    const ink = (surface: HTMLElement): number => {
      const host = surface.getBoundingClientRect();
      scratch.width = Math.max(1, Math.round(host.width / 8));
      scratch.height = Math.max(1, Math.round(host.height / 8));
      sctx.fillStyle = "#000";
      sctx.fillRect(0, 0, scratch.width, scratch.height);
      for (const canvas of surface.querySelectorAll("canvas")) {
        const box = canvas.getBoundingClientRect();
        if (box.width < 50 || canvas.width === 0) continue;
        let opacity = 1;
        for (let el: Element | null = canvas; el && el !== document.body; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity || 1);
        if (opacity <= 0) continue;
        sctx.globalAlpha = opacity;
        sctx.drawImage(canvas, (box.x - host.x) / 8, (box.y - host.y) / 8, box.width / 8, box.height / 8);
      }
      const data = sctx.getImageData(0, 0, scratch.width, scratch.height).data;
      const seen = new Uint32Array(256);
      const light = new Uint8Array(data.length / 4);
      for (let i = 0; i < light.length; i += 1) {
        light[i] = Math.round(0.2126 * data[4 * i]! + 0.7152 * data[4 * i + 1]! + 0.0722 * data[4 * i + 2]!);
        seen[light[i]!]! += 1;
      }
      // The ground is the commonest light.
      const ground = seen.indexOf(Math.max(...seen));
      return light.reduce((sum, v) => sum + Math.max(0, v - ground), 0);
    };
    const incoming = (): string | null => {
      const hex = document.querySelector<HTMLCanvasElement>('[data-testid="hex-board-map"] canvas')?.dataset.frame;
      if (hex) return `hex ${JSON.stringify((JSON.parse(hex) as { offset: unknown }).offset)}`;
      const camera = document.querySelector('[data-testid="ontology-map"]') ? w.__atlasMap?.camera() : null;
      return camera ? `flat ${camera.x.toFixed(2)},${camera.y.toFixed(2)},${camera.scale.toFixed(4)}` : null;
    };
    const channel = new MessageChannel();
    let queued = false;
    channel.port1.onmessage = () => {
      queued = false;
      const surface = document.querySelector<HTMLElement>('[data-testid="topology-map-surface"]');
      if (surface) w.__frames.push({ phase: w.__atlasMapMorph?.live()?.phase ?? null, ink: ink(surface), incoming: incoming() });
    };
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => raf((time) => {
      callback(time);
      if (queued) return;
      queued = true;
      channel.port2.postMessage(0);
    });
  });
}

async function settled(page: Page, view: View): Promise<void> {
  if (view === "hex") await expect(page.getByTestId("hex-board-map")).toHaveAttribute("data-hex-ready", "true");
  else await waitForMapSettled(page);
}

test("a pick from the View menu into Hex and back shows one of the two views, or the overlay, on every frame", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 860 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  await installSampler(page);
  await openMapOnApp(page, "/ko/topology/?synth=300&guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await settled(page, "flat");

  for (const to of ["hex", "flat"] as const) {
    const menu = page.getByTestId("topology-view-3d-menu");
    await page.getByTestId("topology-view-3d").click();
    await waitForAnimationsDone(menu);
    const runs = await page.evaluate(() => {
      const w = window as unknown as SamplerWindow;
      w.__frames.splice(0, w.__frames.length - 1);
      return w.__atlasMapMorph.records().length;
    });
    await page.getByTestId(`topology-view-3d-choice-${to}`).click();
    await page.waitForFunction((count) => {
      const records = (window as unknown as SamplerWindow).__atlasMapMorph.records();
      return records.length > count && records.at(-1)!.doneMs !== null && !document.querySelector('[data-testid="map-layout-morph"]');
    }, runs, { polling: "raf" });
    await settled(page, to);
    const { frames, run } = await page.evaluate(() => {
      const w = window as unknown as SamplerWindow;
      return { frames: w.__frames, run: w.__atlasMapMorph.records().at(-1)! };
    });

    expect(run.mode, `the pick of ${to} carried its concepts`).toBe("ghost");
    expect(run.settledBy, "nothing cut the travel short").toBeNull();
    const start = frames.findIndex((f) => f.phase !== null);
    expect(start, "the overlay was never seen").toBeGreaterThan(0);
    const floor = INK_FLOOR * Math.min(frames[start - 1]!.ink, frames.at(-1)!.ink);
    expect(frames.slice(start).filter((f) => f.ink < floor).map((f) => `${f.ink} (${f.phase})`), `light fell under ${Math.round(floor)} on the way to ${to}`).toEqual([]);
    const drawn = frames.slice(start).filter((f) => f.incoming?.startsWith(to));
    expect(drawn.some((f) => f.phase !== null), "the incoming view drew under the overlay").toBe(true);
    expect([...new Set(drawn.map((f) => f.incoming))], "the incoming camera moved after the handoff").toHaveLength(1);
  }
});
