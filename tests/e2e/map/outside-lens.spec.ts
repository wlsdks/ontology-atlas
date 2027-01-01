import { expect, test, type Page } from "@playwright/test";

import type { TicketsOutsideScopeInput, TicketsOutsideScopeOutput } from "../../../src/shared/contract/tickets";
import { installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { waitForMapStill } from "../settle";
import { outsideAnswers } from "../tickets/outside-answers";
import { shopTickets } from "../tickets/shop-tickets";
import { ticketFakes } from "../tickets/ticket-fakes";
import { keepMapProbe, openMapOnApp } from "./open-map-on-app";

/** The scopes tickets often went beyond: the list beside the lines on the map, how each leads to the other, and the ways in and out. */

const MAP = "/en/topology/?guides=off";
const CART = "capabilities/cart>capabilities/stock-reservation";
const CHECKOUT = "capabilities/checkout>src/mail/";
const REFUND = "capabilities/refund>src/integrations/payment-providers/settlement-documents/";
const VIEW = "topology-view-3d";

type Answer = (input: TicketsOutsideScopeInput) => TicketsOutsideScopeOutput | Promise<TicketsOutsideScopeOutput>;

interface Drawn {
  figure: number;
  look: string;
  at: { x: number; y: number };
}

const lens = (page: Page) => page.getByTestId("outside-lens");
const row = (page: Page, key: string) => lens(page).locator(`[data-relation="${key}"]`);
const query = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);
const chosenRows = (page: Page) => lens(page).locator('[aria-pressed="true"]');

/** Opens a map address with the shop's tickets; what the page asks about the lines goes to `answer`. */
async function openMap(page: Page, address = MAP, answer: Answer = () => outsideAnswers(Date.now()).lines) {
  await page.setViewportSize({ width: 1512, height: 945 });
  await installDesktopRailRuntime(page, storefrontSampleFiles(), undefined, { replaceFixture: true });
  const asked: TicketsOutsideScopeInput[] = [];
  const planted = shopTickets(Date.now());
  planted.outside = outsideAnswers(Date.now()).lines;
  await fakeOperations(page, {
    ...ticketFakes(planted).fakes,
    tickets_outside_scope: (input) => {
      asked.push(input);
      return answer(input);
    },
  });
  await keepMapProbe(page);
  await openMapOnApp(page, address);
  return asked;
}

/** The numbers the last frame drew, in window px, once the camera has landed. */
async function numbersOn(page: Page): Promise<Drawn[]> {
  const read = () => page.evaluate(() => {
    interface Box { minX: number; maxX: number; minY: number; maxY: number }
    const map = window.__atlasMap as unknown as { lensLines?: () => { numbers: { figure: number; look: string; box: Box }[] } | null };
    const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
    return (map.lensLines?.()?.numbers ?? []).map(({ figure, look, box }) => ({ figure, look: JSON.stringify(look), at: { x: Math.round(canvas.left + (box.minX + box.maxX) / 2), y: Math.round(canvas.top + (box.minY + box.maxY) / 2) } }));
  });
  let last: Drawn[] = [];
  await expect.poll(async () => {
    const now = await read();
    const isStill = now.length > 0 && JSON.stringify(now) === JSON.stringify(last);
    last = now;
    return isStill;
  }, { intervals: [250], timeout: 15_000 }).toBe(true);
  return last;
}

async function openByView(page: Page) {
  await page.getByTestId(VIEW).click();
  await page.getByTestId("topology-view-menu-outside").click();
}

test("a map without the lens asks nothing of the tickets", async ({ page }) => {
  const ofTheLens: string[] = [];
  page.on("request", (request) => { if (/\/lens\/lines\/|OutsideLensSeat|use-outside-lens\.ts|use-tickets-outside-scope|widgets\/outside-lens/.test(request.url())) ofTheLens.push(request.url()); });
  const asked = await openMap(page);
  await expect(page.getByTestId("ontology-map-canvas")).toBeVisible();
  await page.getByTestId(VIEW).click();
  await expect(page.getByTestId("topology-view-menu-outside")).toHaveText(/Scopes tickets often went beyond/);
  await page.keyboard.press("Escape");
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, -200);
  await waitForMapStill(page, { what: "camera" });
  expect(asked).toEqual([]);
  expect(ofTheLens).toEqual([]);
  expect(await page.evaluate(() => (window.__atlasMap as unknown as { lensLines?: () => unknown }).lensLines?.() ?? null)).toBeNull();
  await openByView(page);
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
  expect(asked.length).toBeGreaterThan(0);
  expect(ofTheLens.length).toBeGreaterThan(0);
});

test("View opens and closes it, and Escape, the cross and Back close it too", async ({ page }) => {
  await openMap(page);
  await openByView(page);
  await expect(lens(page)).toBeFocused();
  await expect(chosenRows(page)).toHaveAttribute("data-relation", CHECKOUT);
  expect(query(page, "lens")).toBe("outside");
  expect((await numbersOn(page)).map(({ figure }) => figure).sort()).toEqual([1, 3, 5]);

  await page.keyboard.press("Escape");
  await expect(lens(page)).toHaveCount(0);
  await expect(page.getByTestId(VIEW)).toBeFocused();
  expect(query(page, "lens")).toBeNull();

  await openByView(page);
  await lens(page).getByRole("button", { name: "Close" }).click();
  await expect(lens(page)).toHaveCount(0);
  await expect(page.getByTestId(VIEW)).toBeFocused();

  await openByView(page);
  await expect(lens(page)).toBeVisible();
  await openByView(page);
  await expect(lens(page)).toHaveCount(0);

  await openByView(page);
  await expect(lens(page)).toBeVisible();
  await page.goBack();
  await expect(lens(page)).toHaveCount(0);
});

test("the search for screens leads to it", async ({ page }) => {
  await openMap(page);
  await expect(page.getByTestId("ontology-map-canvas")).toBeVisible();
  const field = page.getByRole("combobox");
  // The page may not listen for the key yet, so it is pressed until the search is there.
  await expect(async () => {
    if (!(await field.isVisible())) await page.keyboard.press("ControlOrMeta+k");
    await expect(field).toBeFocused({ timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.type("tickets often");
  await page.getByRole("option", { name: /Scopes tickets often went beyond/ }).click();
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
});

test("a row and its line choose each other, and each lights the other under the pointer", async ({ page }) => {
  const asked = await openMap(page);
  await openByView(page);
  await numbersOn(page);
  // The answer comes again with every new stamp and look at the window, with the same lines.
  const before = asked.length;
  await page.evaluate(() => {
    for (const state of ["hidden", "visible"]) {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
      document.dispatchEvent(new Event("visibilitychange"));
    }
  });
  await expect.poll(() => asked.length).toBeGreaterThan(before);

  await row(page, CART).click();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
  await expect(chosenRows(page)).toHaveCount(1);
  await expect(page.getByTestId("outside-lens-sentence")).toHaveText("49 of the 62 tickets with “Shopping Cart” as their scope also changed “Stock Reservation”");
  expect(query(page, "line")).toBe(CART);
  const looks = async () => Object.fromEntries((await numbersOn(page)).map(({ figure, look }) => [figure, look]));
  const afterRow = await looks();
  expect(afterRow[3]).not.toBe(afterRow[1]);
  expect(afterRow[1]).toBe(afterRow[5]);

  const checkout = (await numbersOn(page)).find(({ figure }) => figure === 1)!;
  const plain = await row(page, CHECKOUT).evaluate((element) => getComputedStyle(element).backgroundColor);
  await page.mouse.move(checkout.at.x, checkout.at.y);
  await expect.poll(() => row(page, CHECKOUT).evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe(plain);
  await page.mouse.click(checkout.at.x, checkout.at.y);
  await expect(row(page, CHECKOUT)).toHaveAttribute("aria-pressed", "true");
  expect(query(page, "line")).toBe(CHECKOUT);

  await page.mouse.move(1_000, 850);
  const atRest = (await looks())[3];
  await row(page, CART).hover();
  await expect.poll(async () => (await looks())[3]).not.toBe(atRest);

  await page.keyboard.press("3");
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("2");
  await expect(page.getByTestId("outside-lens-note")).toHaveText("The scope is not on the map, so there is no line.");
});

test("a disc at an end chooses its line, and pressed again opens its card, which Escape closes first", async ({ page }) => {
  await openMap(page);
  await openByView(page);
  await numbersOn(page);
  const canvas = (await page.getByTestId("ontology-map-canvas").boundingBox())!;
  const cart = (await page.evaluate(() => window.__atlasMap!.nodes())).find(({ label }) => label === "Shopping Cart")!;
  const press = () => page.mouse.click(canvas.x + cart.x, canvas.y + cart.y);
  await press();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
  await numbersOn(page);
  await press();
  await expect(page.getByTestId("map-detail-panel")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("map-detail-panel")).toHaveCount(0);
  await expect(lens(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(lens(page)).toHaveCount(0);
});

test("a line in Tickets leads to the map and back, a weaker one too", async ({ page }) => {
  await openMap(page, "/en/tickets/?tab=relations");
  await page.getByTestId("tickets-for-person").click();
  await page.getByTestId("tickets-relations").locator(`[data-relation="${CART}"]`).first().click();
  await page.getByTestId("tickets-line-on-map").click();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
  await expect(row(page, CART)).toBeFocused();
  await expect(lens(page)).toBeVisible();

  await page.getByTestId("outside-lens-see").click();
  await expect(page.getByTestId("tickets-line-on-map")).toBeVisible();
  expect(query(page, "line")).toBe(CART);
  await page.goBack();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");

  await page.goto(`/en/tickets/?tab=relations&line=${encodeURIComponent(REFUND)}`);
  await page.getByTestId("tickets-line-on-map").click();
  await expect(page.getByTestId("outside-lens-weaker").getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect(lens(page).getByRole("heading", { level: 3 })).toHaveText("Less often");
});

test("the map left with the lens comes back with it, by the menu and after a new start", async ({ page }) => {
  await openMap(page);
  await openByView(page);
  await row(page, CART).click();
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await expect(page.getByTestId("tickets-tabs")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(row(page, CART)).toHaveAttribute("aria-pressed", "true");
});

test("a line of the address that is none any more leaves it, and the first is chosen", async ({ page }) => {
  await openMap(page, `${MAP}&lens=outside&line=${encodeURIComponent("capabilities/cart>src/gone/")}`);
  await expect(chosenRows(page)).toHaveAttribute("data-relation", CHECKOUT);
  await expect.poll(() => query(page, "line")).toBeNull();
  expect(query(page, "lens")).toBe("outside");
});

test("few tickets, and no line at all, leave the map as it is and say why", async ({ page }) => {
  let now: "few" | "no-line" = "few";
  await openMap(page, `${MAP}&lens=outside`, () => outsideAnswers(Date.now())[now]);
  await expect(lens(page)).toContainText("Once 8 tickets have the same place as their scope, Atlas shows whether other places often changed too.");
  expect(await page.evaluate(() => (window.__atlasMap as unknown as { lensLines?: () => unknown }).lensLines?.() ?? null)).toBeNull();
  await page.getByTestId("outside-lens-see").click();
  await expect(page.getByTestId("tickets-relations")).toBeVisible();
  now = "no-line";
  await page.goto(`${MAP}&lens=outside`);
  await expect(lens(page)).toContainText("No place outside a scope changed especially often");
});

test("a first reading says how far it is, and its lines come in its place", async ({ page }) => {
  let isRead = false;
  await openMap(page, `${MAP}&lens=outside`, () => (isRead ? outsideAnswers(Date.now()).lines : outsideAnswers(Date.now()).reading));
  await expect(page.getByTestId("outside-lens-says")).toContainText("1,200 of 30,000");
  isRead = true;
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
  expect(await numbersOn(page)).toHaveLength(3);
});

test("a map that keeps moving is said to be unread, and one press asks by it once more", async ({ page }) => {
  let isHeld = false;
  const asked = await openMap(page, `${MAP}&lens=outside`, ({ map }) => (map && !isHeld ? { kind: "map-moved" } : { ...outsideAnswers(Date.now()).lines, map: map ? "read" : "not-asked" }));
  await expect(lens(page)).toHaveAttribute("data-stand", "map-unread", { timeout: 15_000 });
  await expect(lens(page)).toContainText("The map could not be read, so no lines can be drawn.");
  isHeld = true;
  const before = asked.length;
  await page.getByTestId("outside-lens-again").click();
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
  expect(asked[before]!.map).not.toBeNull();
});

test("tickets that cannot be read say so, and a press reads again", async ({ page }) => {
  let isWell = false;
  await openMap(page, `${MAP}&lens=outside`, () => (isWell ? outsideAnswers(Date.now()).lines : outsideAnswers(Date.now()).unread));
  await expect(lens(page)).toContainText("The tickets could not be read");
  isWell = true;
  await page.getByTestId("outside-lens-again").click();
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
});

test("another view closes the lens, and opening the lens brings Flat", async ({ page }) => {
  await openMap(page);
  await page.getByTestId(VIEW).click();
  await page.getByTestId("topology-view-3d-choice-hex").click();
  await expect(page.getByTestId("topology-map-view")).toHaveAttribute("data-map-view", "hex");
  await openByView(page);
  await expect(page.getByTestId(VIEW)).toHaveAttribute("data-map-view", "flat");
  await expect(lens(page)).toHaveAttribute("data-stand", "lines");
  await page.getByTestId(VIEW).click();
  await page.getByTestId("topology-view-3d-choice-hex").click();
  await expect(lens(page)).toHaveCount(0);
  await expect.poll(() => query(page, "lens")).toBeNull();
});
