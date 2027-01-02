import { expect, test, type Page } from "@playwright/test";

import { FIXTURE_VAULT } from "../fixture-vault";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { dogfoodEvidenceVault } from "../hex-board-vaults";
import { openMapOnApp } from "./open-map-on-app";
import { openSwitcher } from "../app-shell/app-chrome-harness";
import { waitForAnimationsDone, waitForBoxStill } from "../settle";
import { MAP_CHAT_DOOR, takeMoruOff } from "../map-chat-door";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * The map's floating chrome is one surface per job: the command bar (folder, search, view,
 * recent), the agent surface (the agent once, then notifications), under it the talk's door with
 * Moru off, the legend with the code-coverage fact at the bottom-left, and the camera group with
 * its scope at the bottom-right.
 * At the two widths a laptop opens, in Korean and English, with and without a live agent session,
 * no two of them overlap each other, the concept list or the inspector, and the coverage fact
 * stands whole or not at all.
 */

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const DAY_MS = 86_400_000;

/** A recorded analysis and one finished job, and with `session` a live agent: the widest chrome the map draws. */
function crowdedFolder({ session = true } = {}): Record<string, string> {
  const analysis = (number: number, agoMs: number) => JSON.stringify({
    v: 1, analysis: `analysis-${number}`, number, session: `session-${number}`, origin: "session",
    startedAt: ago(agoMs + 60_000), at: ago(agoMs), agent: "claude-code", sourceCommit: null, sourceDirty: null,
    abilities: { total: 100, offMap: 93 }, areas: { total: 9, notMapped: 3 }, concepts: { added: 4, changed: 1, removed: 0 },
  });
  const write = (iso: string) => JSON.stringify({
    v: 1, at: iso, tool: "add_concept", target: "capabilities/checkout", summary: "add_concept", agent: "claude-code", why: null,
  });
  const heartbeat = JSON.stringify({
    agent: "claude-code",
    state: "editing",
    focus: { summary: "relations", ontologySlug: null, files: [] },
    plan: [],
    evidence: { mcp: [], source: [], codegraph: [], verification: [] },
    updatedAt: ago(1_000),
  });
  return {
    "storefront.md": `${FIXTURE_VAULT["storefront.md"]}\n## Uncertainty\n\n- Not mapped yet: 3 of 9 areas, 93 of 100 abilities.\n`,
    ".ontology-atlas/map-analysis.jsonl": `${analysis(1, 20 * DAY_MS)}\n${analysis(2, 14 * DAY_MS)}\n`,
    ".ontology-atlas/activity.jsonl": `${write(ago(21 * 60_000))}\n${write(ago(20 * 60_000))}\n`,
    ...(session ? { ".ontology-atlas/agent-activity.json": `${heartbeat}\n` } : {}),
  };
}

interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** The visible boxes of the chrome surfaces and the panels they share the map with. */
async function chromeBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    // A group that receded with its column (opacity 0 on an ancestor) is not drawn.
    const visible = (element: Element | null) => {
      if (!(element instanceof HTMLElement)) return null;
      if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
      const rect = element.getBoundingClientRect();
      return rect.width === 0 || rect.height === 0 ? null : rect;
    };
    const named: Array<[string, Element | null]> = [
      ["command bar", document.querySelector('[data-testid="map-command-bar"]')],
      ["context chips", document.querySelector('[data-testid="topology-status-chip-group"]')],
      ["agent surface", document.querySelector('[data-testid="map-activity-group"]')],
      ["talk door", document.querySelector('[data-chrome-group="talk-door"]')],
      ["legend", document.querySelector('[data-testid="map-legend"]')],
      ["camera group", document.querySelector('[data-testid="map-camera-group"]')],
      ["concept list", document.querySelector('[data-testid="topology-index-panel"]')],
      ["inspector", document.querySelector('[data-testid="topology-node-popover-positioner"]')],
    ];
    return named.flatMap(([name, element]) => {
      const rect = visible(element);
      return rect ? [{ name, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }] : [];
    });
  });
}

function overlaps(a: Box, b: Box): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

async function expectNoOverlap(page: Page, label: string) {
  const boxes = await chromeBoxes(page);
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1)) {
      expect(overlaps(a, b), `${label}: ${a.name} overlaps ${b.name}`).toBe(false);
    }
  }
  return boxes;
}

/** The coverage fact either stands whole on one line inside the legend or is not drawn: never clipped. */
async function coverageFact(page: Page) {
  return page.evaluate(() => {
    const trigger = document.querySelector<HTMLElement>('[data-testid="map-analysis-chip-trigger"]');
    if (!trigger || !trigger.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return { shown: false, clipped: false, lines: 0 };
    const legend = document.querySelector<HTMLElement>('[data-testid="map-legend"]')!;
    const rect = trigger.getBoundingClientRect();
    const room = legend.getBoundingClientRect();
    const label = trigger.querySelector<HTMLElement>("[data-chip-label]")!;
    return {
      shown: true,
      clipped: label.scrollWidth > label.clientWidth + 1 || rect.right > room.right + 1 || rect.left < room.left - 1,
      lines: label.getClientRects().length,
    };
  });
}

async function expectFactWholeOrAbsent(page: Page, label: string) {
  const fact = await coverageFact(page);
  if (fact.shown) {
    expect(fact.clipped, `${label}: the coverage fact is clipped`).toBe(false);
    expect(fact.lines, `${label}: the coverage fact wraps`).toBe(1);
  }
  return fact;
}

/** The legend's keys whose words run past its frame. */
async function keysPastTheFrame(page: Page): Promise<string[]> {
  return page.getByTestId("map-legend").evaluate((legend) => {
    const frame = legend.getBoundingClientRect();
    return [...legend.querySelectorAll("[data-legend-key]")].flatMap((key) => {
      const words = document.createRange();
      words.selectNodeContents(key);
      return words.getBoundingClientRect().right > frame.right + 1 ? [key.textContent ?? ""] : [];
    });
  });
}

async function openCrowdedMap(page: Page, locale: string, width: number, height: number, query: string, { changes = true, session = true } = {}) {
  await page.setViewportSize({ width, height });
  await installDesktopRailRuntime(page, crowdedFolder({ session }), undefined, { writable: true });
  await openMapOnApp(page, `/${locale}/topology/?e2e=1&guides=off${query}`);
  await expect(page.getByTestId("topology-search-action-lane")).toBeAttached({ timeout: 30_000 });
  if (changes) await expect(page.getByTestId("agent-changes-chip"), "the finished job did not reach the agent changes").toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("map-analysis-chip")).toBeAttached();
}

async function expectRestingChrome(page: Page, label: string, width: number, { session = true } = {}) {
  await waitForAnimationsDone(page.getByTestId("map-command-bar"));
  // A surface still fading in has no box yet; the ones compared below all stand first.
  await expect.poll(async () => (await chromeBoxes(page)).map((box) => box.name), { message: `${label}: the resting chrome has not arrived` })
    .toEqual(expect.arrayContaining(["command bar", ...(session ? ["agent surface"] : []), "talk door", "legend", "camera group"]));
  if (session) await waitForAnimationsDone(page.getByTestId("map-activity-group"));
  const boxes = await expectNoOverlap(page, label);
  // The keys settle once the map has drawn its lines. A wide window then has room for the fact; in
  // the smallest one the keys may take it, and then the folder popover says it.
  const legend = page.getByTestId("map-legend");
  if (width >= 1200) await expect(legend, `${label}: the coverage fact has room at rest`).toHaveAttribute("data-coverage-shown", "true");
  await waitForBoxStill(legend);
  const fact = await expectFactWholeOrAbsent(page, label);
  if (!fact.shown) {
    const popover = await openSwitcher(page);
    await expect(popover.getByTestId("vault-switch-header-fact"), `${label}: no surface says the coverage fact`).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
  }
  await expect.poll(() => page.locator("[data-chrome-group]:visible").evaluateAll((groups) => groups.map((group) => group.getAttribute("data-chrome-group")).sort()), { message: `${label}: the chrome's groups are not one per job` })
    .toEqual([...(session ? ["agent-activity"] : []), "camera-help", "identity-find-draw", "legend-coverage", "talk-door"]);
  // The agent surface keeps the command bar's row at every width.
  // With nobody at work there is none: what was done is the agent changes chip in the command bar.
  const top = (name: string) => boxes.find((box) => box.name === name)!.top;
  if (session) expect(Math.abs(top("agent surface") - top("command bar")), `${label}: the agent surface left the top row`).toBeLessThan(1);
  // The scope is said inside the camera group.
  await expect(page.getByTestId("map-camera-group").getByTestId("topology-scope-readout")).toBeVisible();
  // The bar's seat for Recent changes holds the line to Changes; the lens is a View menu row.
  await expect(page.getByTestId("topology-spotlight-toggle")).toHaveCount(0);
}

// The smallest window in English, whose words run longest, and a wide one in Korean: chrome that
// fits both fits the cross between them.
const LOCALE_WINDOWS = [["en", 1040, 720], ["ko", 1512, 900]] as const;

for (const [locale, width, height] of LOCALE_WINDOWS) {
  {
    test(`map chrome in ${locale} at ${width} groups by job, says the session once and overlaps nothing`, async ({ page }) => {
      test.setTimeout(180_000);
      await takeMoruOff(page);
      await openCrowdedMap(page, locale, width, height, "");
      await expectRestingChrome(page, `${locale} ${width} list open`, width);

      await page.goto(`/${locale}/topology/?e2e=1&guides=off&index=collapsed`);
      await expect(page.getByTestId("agent-changes-chip")).toBeVisible({ timeout: 30_000 });
      await expectRestingChrome(page, `${locale} ${width} list folded`, width);
      await expect(page.getByTestId("agent-activity-status-trigger")).toBeVisible();
      const toggle = page.getByTestId(MAP_CHAT_DOOR);
      await expect(toggle).toHaveCount(1);
      await expect(toggle).toHaveText(locale === "ko" ? "대화" : "Chat");
      const words = await page.evaluate(() => document.body.innerText);
      expect(words, "the map still says it is analyzing beside the agent").not.toMatch(/지금 분석 중|analyzing now/);
      if (width < 1200) {
        await page.getByTestId("topology-view-3d").click();
        await expect(page.getByTestId("topology-view-menu-recent")).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await waitForBoxStill(page.getByTestId("map-legend"));
      await expect(page.getByTestId("map-legend").locator("[data-legend-key]").first()).toBeVisible();
      expect(await keysPastTheFrame(page), `${locale} ${width} conversation open`).toEqual([]);

      await page.goto(`/${locale}/topology/?e2e=1&guides=off&index=collapsed&p=capabilities/checkout`);
      await expect(page.getByTestId("topology-node-popover-positioner")).toBeVisible({ timeout: 30_000 });
      await waitForAnimationsDone(page.getByTestId("topology-node-popover-positioner"));
      await waitForAnimationsDone(page.getByTestId("topology-utility-action-lane"));
      await expectNoOverlap(page, `${locale} ${width} inspector`);
      await expectFactWholeOrAbsent(page, `${locale} ${width} inspector`);
    });
  }
}

test("keeps one door to the talk with no session, overlapping nothing at the smallest window or a wide one", async ({ page }) => {
  test.setTimeout(180_000);
  await takeMoruOff(page);
  await installDesktopRailRuntime(page, crowdedFolder({ session: false }), undefined, { writable: true });
  let mounted = false;
  for (const [locale, width, height] of LOCALE_WINDOWS) {
    {
      await page.setViewportSize({ width, height });
      // The folder is chosen once; later visits restore it.
      if (mounted) await page.goto(`/${locale}/topology/?e2e=1&guides=off`);
      else await openMapOnApp(page, `/${locale}/topology/?e2e=1&guides=off`);
      mounted = true;
      const toggle = page.getByTestId(MAP_CHAT_DOOR);
      await expect(toggle).toHaveText(locale === "ko" ? "대화" : "Chat", { timeout: 30_000 });
      await expect(page.getByTestId("agent-activity-status-trigger")).toHaveCount(0);
      await expect(page.getByTestId("map-analysis-chip")).toBeAttached();
      await expectRestingChrome(page, `${locale} ${width} no session`, width, { session: false });
    }
  }
});

/** Every legend key ends left of the camera group, and no chrome surface meets another. */
async function expectLegendClearOfCamera(page: Page, label: string) {
  const legend = page.getByTestId("map-legend");
  await waitForAnimationsDone(legend);
  await expectNoOverlap(page, label);
  await expectFactWholeOrAbsent(page, label);
  const keys = await legend.locator("[data-legend-key]").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().right));
  const cameraLeft = (await page.getByTestId("map-camera-group").boundingBox())!.x;
  expect(Math.max(...keys), `${label}: a legend key runs under the camera group`).toBeLessThanOrEqual(cameraLeft);
}

type LegendSample = { staleEnd: number; keys: number };
type LegendWindow = Window & { __legendSamples?: LegendSample[]; __staleKeyEntrances?: string[]; __releaseEvidence?: () => void };

/**
 * Holds the Git walk's answer until the test lets it go, as the installed app's walk answers after
 * the map has arrived, and samples the legend on every frame it stands on the page. The stale key's
 * entrance is heard as an event, which fires even when a busy machine draws none of its frames.
 */
async function holdEvidenceAndSampleLegend(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as LegendWindow & { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } };
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    w.__releaseEvidence = () => release();
    const internals = w.__TAURI_INTERNALS__;
    if (internals) {
      const invoke = internals.invoke.bind(internals);
      internals.invoke = (cmd, args, options) => (cmd === "open_vault_evidence_states" ? released.then(() => invoke(cmd, args, options)) : invoke(cmd, args, options));
    }
    const samples: LegendSample[] = [];
    w.__legendSamples = samples;
    const entrances: string[] = [];
    w.__staleKeyEntrances = entrances;
    document.addEventListener("animationstart", (event) => {
      if ((event.target as Element).matches('[data-legend-slot="stale"][data-legend-key] > span')) entrances.push(event.animationName);
    });
    const sample = () => {
      const legend = document.querySelector<HTMLElement>('[data-testid="map-legend"]');
      // Laid out and not hidden, at any opacity: a route still fading in shows what it holds.
      if (legend?.checkVisibility({ visibilityProperty: true })) {
        samples.push({
          staleEnd: legend.querySelector('[data-legend-slot="stale"]')!.getBoundingClientRect().right - legend.getBoundingClientRect().left,
          keys: legend.querySelectorAll("[data-legend-key]").length,
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

test("arrives on the map's own ground with its legend whole, then seats every legend key of the product's own map at 1040 clear of the camera group, in Flat and Neural", async ({ page }) => {
  test.setTimeout(180_000);
  // The owner's laptop width, where the coverage fact stands beside the keys.
  await page.setViewportSize({ width: 1512, height: 900 });
  const vault = dogfoodEvidenceVault();
  // The widest legend needs a stale key. A shallow CI checkout gives every file one commit time, so
  // no concept reads stale there; code changed after every document makes the stale key certain.
  const afterEveryDocument = new Date().toISOString();
  for (const [changedPath, change] of Object.entries(vault.changes)) {
    if (change.exists && !changedPath.endsWith(".md")) change.lastChangedAt = afterEveryDocument;
  }
  await installDesktopRailRuntime(page, vault.files, undefined, { replaceFixture: true, gitPathChanges: vault.changes });
  await holdEvidenceAndSampleLegend(page);
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off");
  const legend = page.getByTestId("map-legend");

  // Under the map stands the map's own ground, not the page's warm canvas, before the map view mounts.
  await page.getByTestId("topology-map-surface").waitFor({ state: "attached" });
  const grounds = await page.evaluate(() => {
    let element = document.querySelector('[data-testid="topology-map-surface"]')?.parentElement ?? null;
    while (element && getComputedStyle(element).backgroundColor === "rgba(0, 0, 0, 0)") element = element.parentElement;
    const probe = document.createElement("div");
    probe.style.backgroundColor = "var(--map-canvas-bg-near)";
    document.body.append(probe);
    const map = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { under: element ? getComputedStyle(element).backgroundColor : null, map };
  });
  expect(grounds.under, "the ground under the map surface").toBe(grounds.map);

  // The legend first shows with the coverage fact and its keys at once; the walk's answer, held
  // until the map has arrived as the app's own walk answers, fades the stale key in at the same width.
  await expect(legend.locator("[data-legend-key]")).toHaveCount(4, { timeout: 60_000 });
  await waitForAnimationsDone(legend);
  await page.evaluate(() => (window as LegendWindow).__releaseEvidence!());
  // Every resting Flat key, the stale one included once the evidence is measured; what else the answer
  // calls for (a dashed circle, a concept without a mark) stands after it.
  await expect(legend.locator('[data-legend-slot="stale"][data-legend-key]')).toHaveCount(1, { timeout: 60_000 });
  await waitForAnimationsDone(legend);
  const samples = await page.evaluate(() => (window as LegendWindow).__legendSamples!);
  expect(samples[0]?.keys, "the legend first shows with its keys").toBeGreaterThanOrEqual(4);
  const ends = samples.map((s) => s.staleEnd);
  expect(Math.max(...ends) - Math.min(...ends), "where the stale key ends, from the legend's first frame to the key's arrival").toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as LegendWindow).__staleKeyEntrances), "the stale key fades in").toHaveLength(1);

  // The last key tells how many of them have no mark here. The keys always stand, so at 1040 the scope
  // line gives its room to them; read before that key came, the line was still there.
  await expect(legend.locator('[data-legend-key][data-key-shape="unmarked"]')).toBeVisible();
  const scopeLine = page.getByTestId("map-camera-group").getByTestId("topology-scope-readout");
  await expect(scopeLine, "the scope line at 1512").toBeVisible();
  await page.setViewportSize({ width: 1040, height: 720 });
  await expect(scopeLine, "the scope line at 1040, whose room the keys take").toBeHidden();
  await expectLegendClearOfCamera(page, "dogfood Flat 1040");

  await page.getByTestId("topology-view-3d").click();
  await page.getByTestId("topology-view-3d-choice-neural").click();
  await page.keyboard.press("Escape");
  const neural = legend.getByTestId("topology-neural-legend");
  await expect(neural).toHaveAttribute("data-evidence-availability", "measured", { timeout: 30_000 });
  await expect(neural.getByTestId("topology-neural-legend-stale")).toBeVisible();
  await expectLegendClearOfCamera(page, "dogfood Neural 1040");
});
