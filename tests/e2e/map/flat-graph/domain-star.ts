import { expect, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { atlasSampleFiles, installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp, READY_AGENT } from "../open-map-on-app";
import { windowRoundMap } from "../../page-fit";
import { waitForMapSettled, waitForMapStill } from "../../settle";
import { elementsByContainer as elementsOfContainers, OPEN_TOKEN_NAMES, type OpenTokens } from "../../../helpers/map-motion/open-star-judge";
import { busyHubFiles, HUB_DISCS } from "../../../helpers/map-motion/busy-hubs";
import type { DialProbe } from "../../../../src/widgets/ontology-map/dial/dial-shapes";
import { MAP_CHAT_DOOR, openMapWidth } from "../../map-chat-door";

export const readDial = (page: Page) => page.evaluate(() => window.__atlasMap!.dial!() as DialProbe);

export const tokenOf = (page: Page, name: string) => page.evaluate((v) => Number(getComputedStyle(document.documentElement).getPropertyValue(v)), name);

/**
 * Records again where the page stands the map and how wide its font sets a text, which the simulated
 * maps read (`flat-map-surroundings.probe.ts`).
 */
export const RECORD_SURROUNDINGS = "pnpm build:unless-built && PLAYWRIGHT_STATIC=1 PLAYWRIGHT_SURFACE=app PLAYWRIGHT_PROBES=1 RECORD_MAP_SURROUNDINGS=1 pnpm exec playwright test flat-map-surroundings";

const FLAT_ADDRESS = "/en/topology/?guides=off&e2e=1";

/** The pages that already hold the Atlas sample folder, so a second open only visits the address. */
const foldersMounted = new WeakSet<Page>();

/** The conversation standing open takes the map's right side and folds INDEX, so a page read or recorded without it must not hold one. */
const expectTalk = (page: Page, open: boolean) => expect(page.locator("[data-dock-frame=\"open\"]"), open ? "the conversation stands open" : "no conversation stands open").toHaveCount(open ? 1 : 0);

/** Opens the Atlas sample map on Flat, as large as the page of `viewport`, with the agent dock open on the right when `dock`. */
export async function openDogfoodFlat(page: Page, viewport: { width: number; height: number }, dock: boolean): Promise<void> {
  await page.setViewportSize(windowRoundMap(viewport));
  if (foldersMounted.has(page)) {
    await page.goto(FLAT_ADDRESS, { waitUntil: "domcontentloaded" });
  } else {
    await installDesktopRailRuntime(page, atlasSampleFiles(), READY_AGENT, { replaceFixture: true });
    await openMapOnApp(page, FLAT_ADDRESS, { waitUntil: "domcontentloaded" });
    foldersMounted.add(page);
  }
  await waitForMapSettled(page, { timeout: 90_000 });
  await page.waitForFunction(() => window.__atlasMap?.dial?.()?.owns === true, undefined, { timeout: 90_000 });
  if (dock) {
    await page.getByTestId(MAP_CHAT_DOOR).click();
    await expect(page.getByTestId("analysis-workbench")).toBeVisible();
    await page.waitForFunction(() => {
      const surface = document.querySelector("[data-agent-dock-surface=\"inset\"]");
      const frame = document.querySelector("[data-agent-dock-frame]");
      return surface && frame && Number(getComputedStyle(surface).opacity) > 0.99 && [...surface.getAnimations(), ...frame.getAnimations()].every((a) => a.playState !== "running");
    });
    expect(await openMapWidth(page), "the dock takes the map's right side").toBeLessThan((await canvasBox(page)).width - 300);
  }
  await expectTalk(page, dock);
  await waitForMapStill(page);
}

/** Opens the vault of busy hubs (`busy-hubs.ts`) on Flat, as large as the page of `viewport`, every concept read and placed. */
export async function openBusyHubs(page: Page, viewport: { width: number; height: number }, elementNeeds = false): Promise<void> {
  await page.setViewportSize(windowRoundMap(viewport));
  await installDesktopRailRuntime(page, busyHubFiles(elementNeeds), undefined, { replaceFixture: true });
  await openMapOnApp(page, FLAT_ADDRESS, { waitUntil: "domcontentloaded" });
  await page.waitForFunction((discs) => {
    const dial = window.__atlasMap?.dial?.();
    const drawn = window.__atlasMap?.nodes().filter((n) => n.kind === "domain" || n.kind === "capability").length;
    return dial?.owns === true && (dial as DialProbe).placement.state === "settled" && drawn === discs && document.querySelector("[data-vault-load-progress]") === null;
  }, HUB_DISCS, { timeout: 120_000 });
  await expectTalk(page, false);
  await waitForMapStill(page);
}

/** Each capability's or domain's own elements, from the map's containment edges. */
export const elementsByContainer = async (page: Page): Promise<Map<string, string[]>> => elementsOfContainers(await page.evaluate(() => window.__atlasMap!.edges()));

export async function canvasBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.getByTestId("ontology-map-canvas").boundingBox();
  if (box === null) throw new Error("the map canvas has no box");
  return box;
}

/** Waits until the camera and the attention motion rest, the pointer parked off every mark. */
export async function settleSelection(page: Page): Promise<void> {
  const box = await canvasBox(page);
  await page.mouse.move(box.x + 2, box.y + box.height - 2);
  await waitForMapStill(page, { what: "camera" });
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.dialMotionSettled?.() === true)).toBe(true);
}

/** Presses a concept at its drawn centre and waits for the selection to land. */
export async function pressAt(page: Page, id: string, at: { x: number; y: number }): Promise<void> {
  const box = await canvasBox(page);
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection().nodeId), `pressed ${id} at ${Math.round(at.x)},${Math.round(at.y)}`).toBe(id);
  await settleSelection(page);
}

/** Escape on the map, which clears the selection while no dock is open above it. */
export async function deselect(page: Page): Promise<void> {
  await page.getByTestId("ontology-map-canvas").focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => window.__atlasMap!.selection().nodeId)).toBeNull();
  await settleSelection(page);
}

export async function readOpenTokens(page: Page): Promise<OpenTokens> {
  const read = await Promise.all(Object.entries(OPEN_TOKEN_NAMES).map(async ([key, name]) => [key, await tokenOf(page, `--map-graph-${name}`)] as const));
  return Object.fromEntries(read) as unknown as OpenTokens;
}

/** How far the canvas's own pixels at a drawn point stand from the ground it draws on, as the widest channel's difference, 0 to 255. */
export const paintedOverGround = (page: Page, at: { x: number; y: number }) => page.evaluate(({ x, y }) => {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-testid='ontology-map-canvas']")!;
  const dpr = canvas.width / canvas.getBoundingClientRect().width;
  const pixel = canvas.getContext("2d")!.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
  const ground = getComputedStyle(document.documentElement).getPropertyValue("--map-canvas-bg-near").trim();
  return Math.max(...[1, 3, 5].map((from, i) => Math.abs(pixel[i]! - Number.parseInt(ground.slice(from, from + 2), 16))));
}, at);
