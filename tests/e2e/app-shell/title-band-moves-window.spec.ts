import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { READY_AGENT } from "../map/open-map-on-app";
import { FIXTURE_OVERVIEW, stubOrganizationBridge } from "../organization/organization-bridge";
import { AGENT_RUNTIME } from "../organization/organization-screen-harness";
import { waitForAnimationsDone, waitForMapStill, waitForPageSettled } from "../settle";
import { MAP_CHAT_DOOR } from "../map-chat-door";

/**
 * **The title band moves the window on every tab.**
 *
 * The installed app draws no native title bar, so the top `--app-title-bar-height` of the window is
 * its grip. Tauri's drag script (`tauri` 2.11, `src/window/scripts/drag.js`) moves the window on a
 * press whose target carries `data-tauri-drag-region` and zooms it on a double click; a page's
 * `PageHeaderBar` is such a region. The code map and the organization map draw no page bar, and
 * their band was the map's own ground: at 1512x949 none of 61 points across the code map's band
 * moved the window, while every other tab's band moved it everywhere but its controls.
 *
 * The faked runtime carries no drag script. `installWindowMoveProbe` lays one in front of the page
 * that applies the same rule to the press a person makes and counts the moves it would start.
 */

declare global {
  interface Window {
    __startsWindowMove: (path: EventTarget[]) => boolean;
    __windowMoves: number;
  }
}

/**
 * The press rule of Tauri's drag script, walked from the press's target outwards: a control stops
 * the walk unless it is itself a region; `deep` covers its whole subtree, `false` refuses, and a bare
 * region counts only a press on itself. Registered first, the listener sees the press first, as the
 * native script's does.
 */
async function installWindowMoveProbe(page: Page) {
  await page.addInitScript(() => {
    const CONTROL_TAGS = new Set(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "LABEL", "SUMMARY"]);
    const CONTROL_ROLES = new Set(["button", "link", "menuitem", "tab", "checkbox", "radio", "switch", "option"]);
    const isControl = (element: HTMLElement) =>
      CONTROL_TAGS.has(element.tagName) ||
      (element.hasAttribute("contenteditable") && element.getAttribute("contenteditable") !== "false") ||
      (element.hasAttribute("tabindex") && element.getAttribute("tabindex") !== "-1") ||
      CONTROL_ROLES.has(element.getAttribute("role") ?? "");
    window.__startsWindowMove = (path) => {
      for (const target of path) {
        if (!(target instanceof HTMLElement)) continue;
        const region = target.getAttribute("data-tauri-drag-region");
        if (region === null) {
          if (isControl(target)) return false;
          continue;
        }
        if (region === "false") return false;
        if (region === "deep") return true;
        return target === path[0];
      }
      return false;
    };
    window.__windowMoves = 0;
    document.addEventListener("mousedown", (event) => {
      if (event.button !== 0 || event.detail !== 1 || !window.__startsWindowMove(event.composedPath())) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.__windowMoves += 1;
    });
  });
}

type BandReading = {
  /** Points across the band, right of the rail, where a press moves the window. */
  moving: Array<{ x: number; y: number }>;
  /** Points where a press neither moves the window nor reaches a control or a panel. */
  stray: string[];
  /** Controls standing in the band whose centre a region that moves the window covers. */
  unreachable: string[];
};

/**
 * Samples the band every 16px at its top, middle and foot. With `ground`, a press that does not move
 * the window may land on anything but the map's ground (a panel's heading is fine); without one, only
 * on a control or the agent's panel, which may stand beside the page. No control in the band but the ground's own may lie under a region that moves the
 * window.
 */
async function readBand(page: Page, ground: string | null): Promise<BandReading> {
  return page.evaluate((groundSelector) => {
    const CONTROL = 'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="radio"], [role="switch"], [role="option"], [tabindex]:not([tabindex="-1"])';
    const band = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-title-bar-height"));
    const railRight = document.querySelector('[data-testid="app-nav-rail"]')?.getBoundingClientRect().right ?? 0;
    const groundElement = groundSelector ? document.querySelector(groundSelector) : null;
    const pathOf = (element: Element) => {
      const path: Element[] = [];
      for (let node: Element | null = element; node; node = node.parentElement) path.push(node);
      return path;
    };
    const name = (element: Element) =>
      `${element.tagName.toLowerCase()}/${(element.closest("[data-testid]") as HTMLElement | null)?.dataset.testid ?? "-"}`;
    const moving: Array<{ x: number; y: number }> = [];
    const stray: string[] = [];
    for (let x = Math.ceil(railRight) + 4; x < window.innerWidth - 2; x += 16) {
      for (const y of [4, band / 2, band - 4]) {
        const hit = document.elementFromPoint(x, y);
        if (!hit) continue;
        if (window.__startsWindowMove(pathOf(hit))) moving.push({ x, y });
        else if (groundElement ? groundElement.contains(hit) : !hit.closest(`${CONTROL}, [data-agent-dock-frame]`)) stray.push(`${x},${y} ${name(hit)}`);
      }
    }
    const unreachable: string[] = [];
    for (const control of document.querySelectorAll<HTMLElement>(CONTROL)) {
      const box = control.getBoundingClientRect();
      if (box.width < 8 || box.height < 8 || box.top >= band - 2 || box.bottom <= 2 || box.left < railRight) continue;
      // The ground (the focusable map canvas, a mark's own button) lies under the band by design.
      if (groundElement?.contains(control) || !control.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const x = box.left + box.width / 2;
      const y = (Math.max(box.top, 0) + Math.min(box.bottom, band)) / 2;
      const hit = document.elementFromPoint(x, y);
      if (hit && window.__startsWindowMove(pathOf(hit))) {
        unreachable.push(`${name(control)} at ${Math.round(x)},${Math.round(y)} -> ${hit ? name(hit) : "none"}`);
      }
    }
    return { moving, stray, unreachable };
  }, ground);
}

async function expectBandMovesWindow(page: Page, ground: string | null) {
  // The hand comes to the band first, as a press there needs. One still on the concept it pressed keeps the
  // panels that press opened out of the way of a double click for a moment, and the strip stands among them.
  await page.mouse.move(page.viewportSize()!.width / 2, 2);
  const reading = await readBand(page, ground);
  expect(reading.stray, "a press on the band lands where it neither moves the window nor reaches a control").toEqual([]);
  expect(reading.unreachable, "a region that moves the window covers a control in the band").toEqual([]);
  expect(reading.moving.length, "nothing in the band moves the window").toBeGreaterThan(0);
  return reading;
}

const windowMoves = (page: Page) => page.evaluate(() => window.__windowMoves);
const camera = (page: Page) => page.evaluate(() => window.__atlasMap!.camera()!);

/** A stretch of bare map below the band, clear of every mark and name, where a pan can start. */
async function bareGroundBelowBand(page: Page) {
  const point = await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!;
    const box = canvas.getBoundingClientRect();
    const probe = window.__atlasMap!;
    const marks = probe
      .nodes()
      .filter((node) => !node.hidden && (node.alpha ?? 1) > 0.05)
      .map((node) => ({ x: box.x + node.x, y: box.y + node.y, r: Math.max(node.radius, 8) }));
    const names = probe.labels().map((label) => ({
      x: box.x + (label.minX + label.maxX) / 2,
      y: box.y + (label.minY + label.maxY) / 2,
      r: Math.hypot(label.maxX - label.minX, label.maxY - label.minY) / 2,
    }));
    for (let fy = 0.3; fy <= 0.75; fy += 0.025) {
      for (let fx = 0.3; fx <= 0.7; fx += 0.02) {
        const x = box.x + box.width * fx;
        const y = box.y + box.height * fy;
        if (document.elementFromPoint(x, y) !== canvas || document.elementFromPoint(x + 120, y) !== canvas) continue;
        if ([...marks, ...names].every((mark) => Math.hypot(mark.x - x, mark.y - y) - mark.r > 40)) return { x, y };
      }
    }
    return null;
  });
  expect(point, "no bare stretch of map to start a pan on").not.toBeNull();
  return point!;
}

async function pressAndDrag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 12 });
  await page.mouse.up();
}

test("the code map's title band moves the window between its controls, and the map pans from below it", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1512, height: 949 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installWindowMoveProbe(page);
  await installDesktopRailRuntime(page, {}, READY_AGENT);
  await page.goto("/ko/?guides=off&e2e=1", { waitUntil: "domcontentloaded" });
  await page.getByTestId("first-run-open").click();
  await waitForMapStill(page);
  const GROUND = '[data-testid="topology-map-view"]';

  const resting = await test.step("at rest the band moves the window everywhere but the toolbar, the concept list and the agent button", () =>
    expectBandMovesWindow(page, GROUND));

  await test.step("a press dragged from the band moves the window and leaves the map where it was", async () => {
    const before = await camera(page);
    const middle = resting.moving.find((point) => point.x > 1100 && point.y > 10) ?? resting.moving[0];
    await pressAndDrag(page, middle, 60, 120);
    expect(await windowMoves(page)).toBe(1);
    await waitForMapStill(page, { what: "camera" });
    expect(await camera(page)).toEqual(before);
  });

  await test.step("a press dragged from the bare map below the band pans it and leaves the window", async () => {
    const before = await camera(page);
    await pressAndDrag(page, await bareGroundBelowBand(page), 120, 0);
    await waitForMapStill(page, { what: "camera" });
    expect((await camera(page)).x).not.toBe(before.x);
    expect(await windowMoves(page)).toBe(1);
  });

  await test.step("with a concept's panel open below it, the band still moves the window", async () => {
    const domain = await page.evaluate(() => {
      const box = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
      const node = window.__atlasMap!.nodes().find((candidate) => !candidate.hidden && candidate.kind === "domain")!;
      return { x: box.left + node.x, y: box.top + node.y };
    });
    await page.mouse.click(domain.x, domain.y);
    const panel = page.getByTestId("map-detail-panel");
    await expect(panel).toBeVisible();
    await waitForAnimationsDone(panel);
    const band = await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-title-bar-height")));
    expect((await panel.boundingBox())!.y, "the panel leaves the band free").toBeGreaterThanOrEqual(band);
    await expectBandMovesWindow(page, GROUND);
    await page.getByTestId("map-detail-panel-close").click();
    await expect(panel).toHaveCount(0);
  });

  await test.step("with the agent dock open, its controls answer and the band beside it still moves the window", async () => {
    await page.getByTestId(MAP_CHAT_DOOR).click();
    await expect(page.locator('aside[data-agent-dock-surface="inset"]')).toHaveAttribute("data-surface-state", "entered");
    await waitForAnimationsDone(page.locator("main"));
    await expectBandMovesWindow(page, GROUND);
  });

  await test.step("every other tab's band moves the window everywhere but its controls", async () => {
    const tiles = await page.locator('[data-testid^="app-nav-rail-item-"]').evaluateAll((items) =>
      items.map((item) => item.getAttribute("data-testid")!).filter((id) => id !== "app-nav-rail-item-map"));
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      await page.getByTestId(tile).click();
      await expect(page.getByTestId(tile)).toHaveAttribute("data-active", "true");
      await waitForPageSettled(page);
      await test.step(tile, () => expectBandMovesWindow(page, null));
    }
  });
});

const TEMPLATE = readFileSync(path.resolve(import.meta.dirname, "../../../templates/organization/_template.md"), "utf8");

test("the organization map's title band moves the window between its controls", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await installWindowMoveProbe(page);
  await installDesktopRailRuntime(
    page,
    {
      "organization/_template.md": TEMPLATE,
      "organization/roles/claims-team-lead.md": "---\ntype: role\ntitle: Claims team lead\n---\n\nLeads the claims team.\n",
    },
    { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] },
    { replaceFixture: true },
  );
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW);
  await mountDesktopVault(page);
  await page.waitForURL(/\/en\/today\/$/);
  await page.goto("/en/organization-map/");
  await expect(page.getByTestId("organization-map-page")).toHaveAttribute("data-organization-map-state", "ready");
  await waitForPageSettled(page);

  const reading = await expectBandMovesWindow(page, '[data-testid="organization-map"]');
  await pressAndDrag(page, reading.moving[Math.floor(reading.moving.length / 2)], 60, 120);
  expect(await windowMoves(page)).toBe(1);
});
