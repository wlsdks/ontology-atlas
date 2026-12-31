import { expect, test, type Page } from "@playwright/test";

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";
import { shopTickets } from "./shop-tickets";
import { countedOver, ticketFakes, type PlantedTickets } from "./ticket-fakes";

/** From a concept on the map to the tickets about it and to the Wiki's page of its code, and back. */

const CANCEL = "capabilities/order-cancel";
/** The smallest window, which has room for the list or for a ticket. */
const SMALLEST = { width: 1040, height: 720 };
const ABOUT = ["T-20", "T-12"];
const DAY_MS = 86_400_000;

/** T-12 changed a file of the concept and was merged ten days ago, T-20 names the concept, and T-22 names all of `src/`. */
function plant(planted: PlantedTickets, about: string[]) {
  const named = planted.opened["T-20"];
  if (planted.list.kind !== "read" || named?.kind !== "open") throw new Error("the shop's tickets are read");
  const { list } = planted;
  const old = structuredClone(named);
  const at = new Date(Date.now() - 10 * DAY_MS).toISOString();
  Object.assign(old.ticket.row, { number: "T-12", title: "Give the stock back when an order is cancelled", landedAt: at, writtenAt: at, beganAt: at, lastWordAt: at, places: [{ kind: "path", path: "src/orders/cancel.ts" }] });
  Object.assign(old.ticket, { found: [], decided: [] });
  old.ticket.left = [{ ...old.ticket.left[0]!, line: "L1", about: "stock", text: "Stock of a bundle is not given back", settled: null, alsoLeftBy: 0 }];
  planted.opened["T-12"] = old;
  list.rows.push({ kind: "ticket", row: old.ticket.row });
  for (const read of list.rows) if (read.kind === "ticket" && read.row.number === "T-22") read.row.places = [{ kind: "path", path: "src/" }];
  planted.about = { [CANCEL]: about };
}

async function openConcept(page: Page, { hasGit = true, hasCode = true, about = ABOUT, size = { width: 1512, height: 949 }, locale = "en", counted = null as Promise<number> | null } = {}) {
  await page.setViewportSize(size);
  const files = storefrontSampleFiles();
  const note = `${CANCEL}.md`;
  if (hasCode) files[note] = files[note]!.replace("\ndomain:", "\npath: src/orders/cancel.ts\ndomain:");
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: files } });
  const planted = shopTickets(Date.now());
  plant(planted, about);
  if (!hasGit) planted.list = { kind: "unread", why: "no-repository" };
  await fakeOperations(page, {
    ...ticketFakes(countedOver(planted, files)).fakes,
    wiki_recent: () => (hasGit ? { kind: "read", recent: [], folders: [], isCut: false } : { kind: "unread", why: "no-repository" }),
    wiki_part: () => ({ kind: "read", lines: 120, filesUnread: 0, reasons: [], repairs: [], rest: [], restCount: 0, isCut: false }),
  });
  if (counted) {
    await fakeOperations(page, {
      tickets_search: async () => ({ kind: "read", rows: Array.from({ length: await counted }, (_, at) => ({ kind: "newer", number: `T-${at + 1}` })), hasMore: false, isStillReading: false }),
    });
  }
  await openMapOnApp(page, `/${locale}/topology/?p=${CANCEL}&guides=off`);
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
}

const rows = (page: Page) => page.getByTestId("tickets-rows").locator('[data-testid^="ticket-row-"]');
const opened = (page: Page) => page.getByTestId("ticket-open");

test("a concept leads to the tickets about it, finished ones too, and the whole list comes back beside the ticket that is open", async ({ page }) => {
  await openConcept(page);
  await expect(page.getByTestId("map-detail-panel-tickets")).toHaveText("2 tickets");
  await page.getByTestId("map-detail-panel-tickets").click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByTestId("ticket-row-T-20")).toBeVisible();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-20");

  await page.getByTestId("ticket-row-T-12").click();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-12");
  await expect(rows(page)).toHaveCount(2);
  await page.getByTestId("tickets-place-all").click();
  await expect(page.getByTestId("ticket-row-T-24")).toBeVisible();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-12");

  // What happened in the list is no step of its own: Back is the map. What the rail opens is the whole list.
  await page.goBack();
  await page.getByTestId("map-detail-panel-tickets").click();
  await expect(page.getByTestId("tickets-place")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("tickets")).toBeHidden();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(page.getByTestId("ticket-row-T-24")).toBeVisible();
  await expect(page.getByTestId("tickets-place")).toHaveCount(0);
});

test("the name over the list and Back both return to the concept, with its panel open", async ({ page }) => {
  await openConcept(page);
  await page.getByTestId("map-detail-panel-tickets").click();
  await page.getByTestId("tickets-place-map").click();
  await expect(page.getByTestId("map-detail-panel")).toContainText("Order Cancellation");
  await page.goBack();
  await expect(page.getByTestId("tickets-place")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("map-detail-panel")).toContainText("Order Cancellation");
  await expect(page.getByTestId("map-detail-panel-tickets")).toHaveText("2 tickets");
});

test("a concept leads to the Wiki's page of its code, which has the lines both tickets left", async ({ page }) => {
  await openConcept(page);
  await page.getByTestId("map-detail-panel-why").click();
  const part = page.getByTestId("wiki-part");
  await expect(part).toHaveAttribute("data-part", new RegExp(CANCEL));
  await expect(part).toContainText("Stock of a bundle is not given back");
  await expect(part).toContainText("The reason is not in the export yet");
});

test("without Git a concept leads to the page that connects the code, and says nothing of tickets", async ({ page }) => {
  await openConcept(page, { hasGit: false });
  await expect(page.getByTestId("map-detail-panel-links")).toHaveText("Why it is this way");
  await page.getByTestId("map-detail-panel-why").click();
  await expect(page.getByRole("button", { name: "Connect code folder" })).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("map-detail-panel-links")).toHaveText("Why it is this way");
});

test("in the smallest window the concept's tickets are listed before one is opened, and the way back holds them all", async ({ page }) => {
  await openConcept(page, { size: SMALLEST, about: ["T-24", "T-22", ...ABOUT] });
  await page.getByTestId("map-detail-panel-tickets").click();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByTestId("ticket-row-T-12")).toBeInViewport();
  await expect(opened(page)).toBeHidden();
  await expect(page.getByTestId("ticket-branch"), "the title bar tells of no ticket that is not shown").toHaveCount(0);

  await expect(page.getByTestId("tickets-rows").locator("[aria-current]"), "no row is marked as open").toHaveCount(0);
  const back = page.getByTestId("page-list-button");
  await expect(back).toBeDisabled();
  await page.getByTestId("ticket-row-T-12").click();
  await expect(opened(page)).toBeVisible();
  await expect(opened(page)).toHaveAttribute("data-ticket", "T-12");
  await expect(page.getByTestId("ticket-branch")).toBeVisible();
  await expect(back).toHaveText("This concept's tickets4");
  await expect(back).toBeFocused();
  await back.click();
  await expect(rows(page)).toHaveCount(4);

  await page.getByTestId("tickets-place-all").click();
  await expect(page.getByTestId("ticket-row-T-23")).toBeVisible();
  await expect(page.getByTestId("tickets-find")).toBeFocused();
  await expect(opened(page)).toBeHidden();
  await page.goBack();
  await expect(page.getByTestId("map-detail-panel")).toContainText("Order Cancellation");
});

test("in the smallest window a concept without tickets says so, and the cross brings the whole list", async ({ page }) => {
  await openConcept(page, { size: SMALLEST, about: [] });
  await page.goto(`/en/tickets/?place=${CANCEL}`);
  await expect(page.getByTestId("tickets-found")).toHaveText("No ticket is about this concept.");
  await expect(opened(page)).toBeHidden();
  await page.getByTestId("tickets-place-all").click();
  await expect(page.getByTestId("ticket-row-T-24")).toBeInViewport();
  await expect(page.getByTestId("tickets-find")).toBeFocused();
});

for (const locale of ["en", "ko", "ja", "zh"]) {
  test(`in ${locale} the tickets of a concept without code come late, move nothing and stand clear of the actions`, async ({ page }) => {
    let count = (_: number) => {};
    await openConcept(page, { hasCode: false, size: SMALLEST, locale, counted: new Promise<number>((told) => { count = told; }) });
    const footer = page.getByTestId("map-detail-panel-footer");
    const ask = page.getByTestId("map-detail-panel-action-ask-agent");
    const reach = page.locator('[data-testid="map-detail-panel"] [data-reach-zone]');
    await expect(ask).toBeVisible();
    await expect(reach.locator("li > button").first(), "the relations are read").toBeVisible();
    const boxes = async () => Promise.all([footer, ask, reach].map((part) => part.boundingBox()));
    await expect(async () => {
      const at = await boxes();
      expect(await boxes(), "the panel has come to rest").toEqual(at);
    }).toPass();
    const before = await boxes();
    await expect(page.getByTestId("map-detail-panel-tickets")).toHaveCount(0);
    count(50);
    const tickets = footer.getByTestId("map-detail-panel-tickets");
    await expect(tickets).toContainText("50");
    expect(await boxes()).toEqual(before);
    const link = (await tickets.boundingBox())!;
    expect(link.x + link.width, "the link ends before the first action").toBeLessThanOrEqual(before[1]!.x);
  });
}
