import { expect, test, type Page } from "@playwright/test";

import "../../atlas-map-probe";
import { installDesktopRailRuntime, readDesktopFile } from "../../desktop-rail-arrival-harness";
import { navigateInApp } from "../../navigate-in-app";
import { waitForMapStill } from "../../settle";

/** Over 320 characters: agents write definitions this long, and the panel once called them missing. */
const LONG =
  "The refund desk returns money to a shopper who asks within thirty days. It checks the order, the " +
  "payment and the reason, then sends the money back the way it came. A refund above the desk's limit " +
  "waits for a manager, who sees the same evidence the desk saw. Nothing is returned twice: the desk " +
  "records each refund against its order before it asks the bank to pay, and reads that record first.";
const TABLE = "The fraud check stops an order\n| only when two signals agree |";
/** The app refuses to write a concept without its own identity. */
const concept = (title: string, body: string) =>
  `---\nkind: capability\nuid: 5f0c2a1e-8d34-4b7a-9c61-${[...title].map((c) => c.charCodeAt(0).toString(16)).join("").padEnd(12, "0").slice(0, 12)}\ntitle: ${title}\ndomain: domains/orders\n---\n\n# ${title}\n\n${body}`;
const REST = "\n\n## Includes\n\n- Partial refunds\n";

const VAULT: Record<string, string> = {
  "atlas.md": "---\nkind: project\ntitle: Shop\ndomains: [domains/orders]\n---\n\n# Shop\n\nThe shop takes orders and returns money.\n",
  "domains/orders.md": "---\nkind: domain\ntitle: Orders\ncapabilities: [capabilities/refund, capabilities/fraud, capabilities/empty]\n---\n\n# Orders\n\nOrders holds what a shopper asked for.\n",
  "capabilities/refund.md": concept("Refund desk", LONG + REST),
  "capabilities/fraud.md": concept("Fraud check", TABLE + REST),
  "capabilities/empty.md": concept("Gift wrap", "## Includes\n\n- Paper\n"),
};

async function openVault(page: Page): Promise<void> {
  await installDesktopRailRuntime(page, VAULT, undefined, { replaceFixture: true, writable: true });
  await page.goto("/en/?guides=off&e2e=1", { waitUntil: "networkidle" });
  await page.getByTestId("first-run-open").click();
  await page.waitForFunction(() => window.__atlasMap?.nodes().filter((n) => n.kind === "capability").length === 3);
  await waitForMapStill(page);
}

async function select(page: Page, id: string): Promise<void> {
  const url = new URL(page.url());
  url.searchParams.set("p", id);
  await navigateInApp(page, `${url.pathname}${url.search}`);
  await expect(page.getByTestId("map-detail-panel")).toHaveAttribute("data-selected-node-id", id);
}

test("a long definition is shown whole, and its edit starts from every word", async ({ page }) => {
  await openVault(page);
  await select(page, "capability:refund");
  const definition = page.getByTestId("map-detail-panel-definition");
  await expect(definition).toHaveAttribute("data-definition", "cut");
  await definition.click();
  await expect(definition).toHaveText(LONG);

  const before = await readDesktopFile(page, "capabilities/refund.md");
  await page.getByTestId("map-detail-panel-edit-menu-trigger").click();
  await page.getByTestId("map-detail-panel-action-describe").click();
  const field = page.getByTestId("map-detail-panel-describe");
  await expect(field).toHaveValue(LONG);
  // Typed, not filled: the field opens with the caret at the start and nothing selected, so nothing is replaced.
  await page.keyboard.type("A refund never changes the order itself. ");
  await field.press("Enter");
  await expect(field).toBeHidden();
  expect(await readDesktopFile(page, "capabilities/refund.md")).toBe(
    before!.replace(LONG, `A refund never changes the order itself. ${LONG}`),
  );
});

test("a definition the panel cannot read is neither called missing nor offered for editing", async ({ page }) => {
  await openVault(page);
  await select(page, "capability:fraud");
  await expect(page.getByTestId("map-detail-panel-definition")).toHaveCount(0);
  await page.getByTestId("map-detail-panel-edit-menu-trigger").click();
  await expect(page.getByTestId("map-detail-panel-action-rename")).toBeVisible();
  await expect(page.getByTestId("map-detail-panel-action-describe")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await select(page, "capability:empty");
  await expect(page.getByTestId("map-detail-panel-definition")).toHaveAttribute("data-definition", "missing");
});
