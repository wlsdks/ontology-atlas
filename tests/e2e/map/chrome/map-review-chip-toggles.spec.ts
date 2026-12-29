import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { openMapOnApp, READY_AGENT } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForAnimationsDone, waitForMapStill } from "../../settle";
import { MAP_CHAT_DOOR, openMapWidth, takeMoruOff } from "../../map-chat-door";

test.use({ contextOptions: { reducedMotion: "no-preference" } });

/**
 * A control may wear the active tone and `aria-pressed` only while the thing it names is on,
 * so pressing the review chip again must close the panel.
 */
test("the agent chip states its own state, closes when pressed again, and the map regains its width", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1512, height: 900 });
  await takeMoruOff(page);
  await installDesktopRailRuntime(page, storefrontSampleFiles(), READY_AGENT, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await waitForMapStill(page, { what: "camera" });

  const chip = page.getByTestId(MAP_CHAT_DOOR);
  const panel = page.getByTestId("analysis-workbench");
  const mapWidth = () => openMapWidth(page);
  await expect(chip).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveCount(0);
  const wide = await mapWidth();
  expect(wide, "the map is already narrow, so the spec spins idle").toBeGreaterThan(1200);

  await chip.click();
  await expect(panel).toBeVisible();
  await expect(chip, "the panel is open but the chip does not report a pressed state").toHaveAttribute("aria-expanded", "true");
  await expect.poll(mapWidth, { message: "the open panel did not take its room from the map" }).toBeLessThan(wide - 100);

  // The same press closes it: a lit control that ignores a press is not a control.
  await chip.click();
  await expect(panel).toHaveCount(0);
  await expect(chip).toHaveAttribute("aria-expanded", "false");

  // The map gets its width back when the panel goes. The panel leaves on a transition, so the
  // width is read until it has come back rather than once on the frame the panel unmounted.
  await expect.poll(mapWidth, { message: "the map did not regain its width after closing" }).toBe(wide);
});

/** One finished job, which gives the toolbar its agent changes. */
const CART_ADDED = `${JSON.stringify({
  v: 1, at: new Date(Date.now() - 20 * 60_000).toISOString(), tool: "add_concept", target: "capabilities/cart", summary: "add_concept", agent: "claude-code", why: null,
})}\n`;

/**
 * A concept's panel starts under Moru's corner, so the tiles above it stay in reach. In Neural the
 * close button folds the panel and keeps the concept selected.
 */
test("the corner tiles stay in reach above a concept's panel, and folding it keeps the concept selected", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, { ...storefrontSampleFiles(), ".ontology-atlas/activity.jsonl": CART_ADDED }, READY_AGENT, { replaceFixture: true });
  await openMapOnApp(page, "/en/topology/?e2e=1&guides=off&view=neural&p=capability%3Acart", { waitUntil: "domcontentloaded" });

  const panel = page.getByTestId("map-detail-panel");
  const chip = page.getByTestId("agent-changes-chip");
  const changes = page.getByTestId("agent-changes-panel");
  await expect(panel).toBeVisible();
  await expect(chip).toBeVisible();
  await waitForAnimationsDone(panel);
  const tiles = (await page.getByTestId("topology-utility-action-lane").boundingBox())!;
  expect(tiles.y + tiles.height, "the panel starts under the tiles").toBeLessThanOrEqual((await panel.boundingBox())!.y);
  await chip.click();
  await expect(changes, "the toolbar takes a press while the panel stands").toBeVisible();
  await chip.click();
  await expect(changes).toBeHidden();
  await expect(panel).toBeVisible();

  await page.getByTestId("map-detail-panel-close").click();
  await expect(panel).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("p"), "folding the panel must not drop the selection").toBe("capability:cart");
  await page.getByTestId(MAP_CHAT_DOOR).click();
  await expect(page.getByTestId("analysis-workbench")).toBeVisible();
});
