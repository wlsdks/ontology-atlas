import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime } from "../desktop-rail-arrival-harness";
import { waitForMapStill } from "../settle";
import { openMapOnApp } from "./open-map-on-app";
import { storefrontSampleFiles } from "./storefront-sample-files";

const HOUR = 3_600_000;

const line = (hoursAgo: number, second: number, tool: string, target: string, summary: string, why: string | null = null) =>
  JSON.stringify({ v: 1, at: new Date(Date.now() - hoursAgo * HOUR + second * 1_000).toISOString(), tool, target, summary, agent: "claude-code", why });

/** An older turn that removed relations of two concepts and edited one of them, and a newer one that edited a third. */
const LOG = `${[
  ...["cart", "refund", "payment-cancel", "stock-tracking"].map((to, index) =>
    line(30, index, "remove_relation", "capabilities/checkout", `remove capabilities/checkout --depends_on--> capabilities/${to}`, "Never called from here")),
  line(30, 5, "remove_relation", "capabilities/refund", "remove capabilities/refund --depends_on--> capabilities/cart"),
  line(30, 6, "patch_concept", "capabilities/refund", "patch_concept capabilities/refund"),
  line(2, 0, "patch_concept", "capabilities/address-book", "patch_concept capabilities/address-book"),
].join("\n")}\n`;

/** Codex, run in a terminal of its own, stopped at a question. */
const heartbeat = () => `${JSON.stringify({
  agent: "codex-mcp-client", state: "blocked", focus: { summary: "Delete the refund capability?", ontologySlug: "capabilities/refund", files: [] },
  plan: [], evidence: { mcp: [], source: [], codegraph: [], verification: [] }, updatedAt: new Date(Date.now() - 1_000).toISOString(),
})}\n`;

async function openMap(page: Page, records: Record<string, string>, query = "") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page, { ...storefrontSampleFiles(), ...records }, undefined, { replaceFixture: true });
  await openMapOnApp(page, `/en/topology/?e2e=1&guides=off${query}`);
}

/** The concepts the map lights, with the number beside each. */
const lit = (page: Page) => page.evaluate(() => {
  const drawn = (window.__atlasMap as { lens?: () => { counts: { id: string; text: string }[]; ranks: unknown[] } | null } | undefined)?.lens?.();
  return drawn ? { counts: drawn.counts.map(({ id, text }) => `${id} ${text}`).sort(), ranks: drawn.ranks.length } : null;
});

test("a turn opens onto its exact changes, lights their concepts, and is seen only when the person says so", async ({ page }) => {
  await openMap(page, { ".ontology-atlas/activity.jsonl": LOG });
  const chip = page.getByTestId("agent-changes-chip");
  const panel = page.getByTestId("agent-changes-panel");
  await expect(chip).toHaveAccessibleName("Agent changes. 2 changes not seen yet", { timeout: 30_000 });
  await waitForMapStill(page, { what: "camera" });

  await chip.click();
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("topology-index-panel"), "the list left its seat").toHaveCount(0);
  const turns = panel.getByTestId("agent-changes-turn");
  await expect(turns).toHaveCount(2);
  await expect(turns.nth(1)).toContainText("5 relations removed · Claude Code");
  expect(await lit(page), "nothing is chosen for the person").toBeNull();

  await turns.nth(1).click();
  const removed = panel.locator('[data-group="relationsRemoved"]');
  await expect(removed.getByTestId("agent-changes-line")).toHaveCount(3);
  await removed.getByTestId("agent-changes-more").click();
  await expect(removed.getByTestId("agent-changes-line")).toHaveCount(5);
  await expect.poll(() => lit(page)).toEqual({ counts: ["capability:checkout 4", "capability:refund 2"], ranks: 0 });
  await turns.nth(0).click();
  await expect.poll(() => lit(page)).toEqual({ counts: ["capability:address-book 1"], ranks: 0 });

  // A line opens its concept, which Escape lets go before it closes the list.
  await panel.getByTestId("agent-changes-line").first().click();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(chip).toBeFocused();
  await expect(page.getByTestId("topology-index-panel")).toBeVisible();
  expect(await lit(page)).toBeNull();
  await expect(chip, "reading a turn does not mark it").toHaveAccessibleName("Agent changes. 2 changes not seen yet");

  await chip.click();
  await panel.getByTestId("agent-changes-mark-seen").click();
  await expect(panel.getByTestId("agent-changes-mark-seen")).toHaveCount(0);
  await expect(chip).toHaveAccessibleName("Agent changes");
  await page.reload();
  await expect(chip).toHaveAccessibleName("Agent changes", { timeout: 30_000 });
});

test("an agent that waits outside this app is told first, with its question and the concept it is about", async ({ page }) => {
  await openMap(page, { ".ontology-atlas/agent-activity.json": heartbeat() });
  const chip = page.getByTestId("agent-changes-chip");
  await expect(chip).toHaveAccessibleName("Agent changes. An agent waits for an answer", { timeout: 30_000 });
  await chip.click();
  const waiting = page.getByTestId("agent-changes-waiting");
  await expect(waiting).toContainText("Codex is asking for permission");
  await expect(waiting).toContainText("Delete the refund capability?");
  await waiting.click();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
});

test("a folder no agent touched offers no agent changes", async ({ page }) => {
  await openMap(page, {});
  await waitForMapStill(page, { what: "camera" });
  await expect(page.getByTestId("topology-index-panel")).toBeVisible();
  await expect(page.getByTestId("agent-changes-chip")).toHaveCount(0);
});
