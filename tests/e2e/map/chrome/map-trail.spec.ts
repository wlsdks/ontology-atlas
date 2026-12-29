import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../../desktop-rail-arrival-harness";
import { installAgentTalks } from "../../agent-talks";
import { openMapOnApp, READY_CLAUDE } from "../open-map-on-app";
import { storefrontSampleFiles } from "../storefront-sample-files";
import { waitForMapStill } from "../../settle";

type MapProbe = {
  selection: () => { nodeId: string | null };
  visits: () => { step: number; box: { minX: number } }[] | null;
  nodes: () => Array<{ hidden: boolean; label: string; x: number; y: number }>;
};

const selection = (page: Page) =>
  page.evaluate(() => (window as unknown as { __atlasMap: MapProbe }).__atlasMap.selection().nodeId);

async function openSampleMap(page: Page, agent?: typeof READY_CLAUDE) {
  await page.setViewportSize({ width: 1512, height: 900 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), agent, { replaceFixture: true });
  await openMapOnApp(page, "/ko/topology/?e2e=1&guides=off", { waitUntil: "domcontentloaded" });
  await page.evaluate(() => document.fonts.ready);
  await waitForMapStill(page);
}

async function clickNode(page: Page, label: string) {
  await waitForMapStill(page);
  const at = await page.evaluate((name) => {
    const m = (window as unknown as { __atlasMap?: MapProbe }).__atlasMap;
    const box = document.querySelector('[data-testid="ontology-map-canvas"]')?.getBoundingClientRect();
    const n = m?.nodes().find((n) => !n.hidden && n.label === name);
    return n && box ? { px: box.left + n.x, py: box.top + n.y } : null;
  }, label);
  expect(at, `${label} was not found on the map, so the spec spins idle`).not.toBeNull();
  await page.mouse.click(at!.px, at!.py);
}

/**
 * Three steps by canvas and panel rows; re-clicking the same node opens the document and exits to
 * the docs view, so it is not used.
 */
async function walkThreeConcepts(page: Page) {
  // Step 1 — click the orders domain (canvas coordinates)
  await clickNode(page, "주문");
  await expect
    .poll(() => selection(page), { timeout: 15_000, message: "did not walk to domain:order" })
    .toBe("domain:order");
  // Step 2 — a domain's panel only counts what it contains, so the cart is clicked on the map.
  await clickNode(page, "장바구니");
  await expect
    .poll(() => selection(page), { timeout: 15_000, message: "did not walk to capability:cart" })
    .toBe("capability:cart");
  // Step 3 — move via the panel's rows.
  await page.getByText("주문서 작성", { exact: true }).first().click();
  await expect
    .poll(() => selection(page), { timeout: 15_000, message: "did not walk to capability:checkout" })
    .toBe("capability:checkout");
}

test("the trail accumulates, lists correctly, jumps back, survives a trip to the Library and clears", async ({ page }) => {
  test.setTimeout(120_000);
  await openSampleMap(page);
  await walkThreeConcepts(page);
  // The chip counts three steps
  const chip = page.getByTestId("topology-trail-chip-trigger");
  await expect(chip, "the trail chip does not count visits").toHaveText(/방문 기록 3/);
  await chip.click();
  // The rows below are `toBeVisible` assertions, which retry on their own — the
  // popover's reveal needs no sleep in front of them.

  // The list, newest first, and the map wear the same numbers, each clear of the list.
  const panel = page.getByTestId("topology-visits-panel");
  await expect(panel.getByTestId("topology-trail-step")).toHaveText(["3", "2", "1"]);
  await expect(panel.getByTestId("topology-trail-when").first()).toHaveText("지금 여기");
  await waitForMapStill(page);
  const listRight = (await panel.boundingBox())!.x + (await panel.boundingBox())!.width - (await page.getByTestId("ontology-map-canvas").boundingBox())!.x;
  const onMap = await page.evaluate(() => (window as unknown as { __atlasMap: MapProbe }).__atlasMap.visits() ?? []);
  expect(onMap.map(({ step }) => step).sort()).toEqual([1, 2, 3]);
  expect(onMap.filter(({ box }) => box.minX < listRight)).toEqual([]);

  // Jump back — pressing the oldest (orders) row returns the selection
  await panel.getByTestId("topology-trail-row").last().click();
  await expect
    .poll(() => selection(page), { timeout: 15_000, message: "the trail row did not take us to that node" })
    .toBe("domain:order");

  await test.step("the trail survives a trip to the Library and back", async () => {
    // The trail lives for the app session: another destination unmounts the map, not the walk.
    const chip = page.getByTestId("topology-trail-chip-trigger");
    const count = await chip.getAttribute("aria-label");
    // The jump closes the list; it opens again to be read.
    await expect(page.getByTestId("topology-trail-row")).toHaveCount(0);
    await chip.click();
    await expect(page.getByTestId("topology-trail-row").first()).toBeVisible();
    const rows = await page.getByTestId("topology-trail-row").allTextContents();
    expect(rows.length, "the walk left no trail to carry").toBeGreaterThan(0);
    await chip.click();
    await expect(page.getByTestId("topology-trail-row")).toHaveCount(0);

    await page.getByTestId("app-nav-rail-item-library").click();
    await page.waitForURL(/\/library/);
    await page.getByTestId("app-nav-rail-item-map").click();
    await page.waitForURL(/\/topology/);
    await expect(page.getByTestId("ontology-map-canvas")).toBeVisible();

    await expect(chip, "returning to the map restarted the walk").toHaveAttribute("aria-label", count!);
    await chip.click();
    await expect(page.getByTestId("topology-trail-row")).toHaveText(rows);
    await chip.click();
    await expect(page.getByTestId("topology-trail-row")).toHaveCount(0);
  });

  /*
   * Clear — the chip disappears, and it now takes **two** presses. Discarding a walked trail
   * asks again before it throws the walk away (`topology.footprint.clearConfirmLabel`), which
   * landed with the map batch. This spec still pressed once and
   * then waited fifteen seconds for a chip that was never going to leave, so the failure read as
   * "clear is broken" when the product had grown a confirmation the walk did not answer.
   */
  await chip.click();
  await page.getByText("지우기", { exact: true }).click();
  await page.getByText("한 번 더 누르면 지워요", { exact: true }).click();
  await expect(chip).toHaveCount(0);
});

test("the walk goes into the chat box and nothing is sent, and closing the list brings the open concept back", async ({ page }) => {
  test.setTimeout(120_000);
  const agents = await installAgentTalks(page);
  await openSampleMap(page, READY_CLAUDE);
  await walkThreeConcepts(page);
  const panel = page.getByTestId("topology-visits-panel");
  await page.getByTestId("topology-trail-chip-trigger").click();
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("map-detail-panel")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await expect(page.getByTestId("topology-trail-chip-trigger")).toBeFocused();

  await page.getByTestId("topology-trail-chip-trigger").click();
  await panel.getByTestId("topology-visits-to-chat").click();
  await expect(page.getByTestId("agent-talk-panel").getByRole("textbox")).toHaveValue(/domains\/order[\s\S]*capabilities\/checkout/);
  expect(agents.talks.filter((talk) => talk.isWorking), "a press fills the box and asks nothing").toEqual([]);
});
