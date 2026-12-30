import { createHash } from "node:crypto";

import type { Page } from "@playwright/test";

import type { LeftInTicket, OpenedTicket, TicketFile, TicketPlace, TicketRow } from "../../../../src/shared/contract/tickets";
import type { WikiChange } from "../../../../src/shared/contract/wiki";
import type { GitFileLines, GitLine } from "../../../../src/shared/lib/git/repository/changes";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { actingRepository } from "../../../../tests/e2e/git/acting-repository";
import { rowLike } from "../../../../tests/e2e/git/repository-answers";
import { keepMapProbe, openMapOnApp } from "../../../../tests/e2e/map/open-map-on-app";
import { ticketFakes, type PlantedTickets } from "../../../../tests/e2e/tickets/ticket-fakes";
import { hashAt } from "../../../../tests/helpers/branch-tree";
import { branchLike, refsWith } from "../../../../tests/helpers/repository-refs";
import { CAPTURED_AT } from "./app-page";
import { installShop, type SiteShot, type SiteWindow } from "./site-shop";
import type { SiteWords } from "./site-words";

/** The windows of the website's Overview that show the shop's code, its tickets and its map. */

const FIX_BRANCH = "fix/free-shipping";
type Lines = readonly string[];
/** Rows drawn as ` same`, `+added` and `-removed`, as Git's screen reads a file; `«»` marks what differs in a line. */
function gitFile(file: string, from: number, drawing: Lines): GitFileLines {
  let [before, after] = [from, from];
  const lines = drawing.map((each): GitLine => {
    const pieces = each.slice(1).split(/[«»]/).map((text, at) => ({ text, marked: at % 2 === 1 })).filter(({ text }) => text !== "");
    if (each[0] === "+") return { kind: "added", old: null, new: after++, pieces };
    if (each[0] === "-") return { kind: "removed", old: before++, new: null, pieces };
    return { kind: "same", old: before++, new: after++, pieces };
  });
  const count = lines.filter(({ kind }) => kind !== "same").length;
  return { path: file, stamp: null, changed: count, shown: count, content: { form: "lines", lines } };
}
const FIX_FILES = [
  gitFile("src/total.mjs", 4, [
    "+// Free shipping looks at the price before the coupon.", " export function total(items, coupon = 0) {", "   const subtotal = items.reduce((sum, item) => sum + item.price * item.count, 0);", "   const paid = subtotal - coupon;",
    "-  const shipping = «paid» >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "+  const shipping = «subtotal» >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "   return paid + shipping;", " }",
  ]),
  gitFile("src/total.test.mjs", 18, [" });", "+", '+test("counts the price before the coupon", () => {', "+  assert.equal(total([{ price: 52_000, count: 1 }], 5_000), 47_000);", "+});"]),
  gitFile("src/coupon.mjs", 9, [" export function receipt(order) {", "-  const id = order.«id»;", "+  const id = order.«number»;", " }"]),
];

const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(CAPTURED_AT - minutes * MINUTE_MS).toISOString();

const concept = (slug: string): TicketPlace => ({ kind: "concept", concept: slug });
const changed = (file: string, added: number, removed = 0): TicketFile => ({ path: file, lines: { added, removed }, isCommitted: true, changedAt: null });
const left = (line: string, text: string, heading: LeftInTicket["heading"]): LeftInTicket =>
  ({ line, heading, by: null, about: text, text, settledBy: "agent", settled: null, alsoLeftBy: 0 }) as LeftInTicket;

function shopTickets({ shop, ticket }: SiteWords): PlantedTickets {
  const row = (number: number, title: string, more: Partial<TicketRow>): TicketRow => ({
    number: `T-${number}`, title, state: "working", agentNow: "works", report: { kind: "not-given" }, agent: "claude-code", task: null, branch: null,
    writtenAt: ago(70), beganAt: ago(70), lastWordAt: ago(5), waitingSinceAt: null, landedAt: null, places: [], outside: 0, sharesWith: [], ...more,
  });
  const pay = concept("domains/payment");
  const lookup = concept("capabilities/order-lookup");
  const ship = row(12, shop.ship, { state: "at-rest", agentNow: "nobody-seen", branch: "fix/free-shipping", beganAt: ago(22), lastWordAt: ago(4), places: [pay], outside: 1, report: { kind: "closed", closedAt: ago(4), left: 3 } });
  const rows = [
    row(13, shop.refund, { state: "waits-for-you", agentNow: "waits-for-you", task: "task-13", branch: "feat/refund-order-number", waitingSinceAt: ago(2), places: [concept("capabilities/refund")] }),
    row(14, shop.search, { branch: "feat/order-search", beganAt: ago(12), places: [lookup] }),
    row(15, shop.stock, { branch: "feat/low-stock", beganAt: ago(1), places: [concept("capabilities/stock-tracking")] }),
    ship,
    row(11, ticket.earlier, { state: "merged", agentNow: "nobody-seen", beganAt: ago(1_600), landedAt: ago(1_500), places: [concept("capabilities/cart")], report: { kind: "closed", closedAt: ago(1_510), left: 0 } }),
  ];
  const open = (of: TicketRow, more: Partial<OpenedTicket> = {}) => ({
    kind: "open" as const,
    ticket: {
      row: of, writtenBy: "agent" as const, asked: of.title, askedIs: "their-words" as const, folder: "/shop", sessionPlace: { repositoryPath: "/shop", worktree: "shop" }, wentOn: [],
      mayChange: of.places, widened: [], mustNot: [], doneWhen: [], found: [], did: [], decided: [], from: [], left: [],
      commits: { base: null, newest: null, newestAt: null, landed: null, made: [] },
      changes: { kind: "read" as const, total: 0, outside: 0, places: of.places.map((place) => ({ of: { kind: "scope" as const, place }, files: [] })) },
      map: "read" as const, markdown: "", path: `/shop/.git/ontology-atlas/tickets/${of.number}.md`, ...more,
    } as OpenedTicket,
  });
  return {
    list: { kind: "read", rows: rows.map((each) => ({ kind: "ticket" as const, row: each })), keeps: { groups: [], more: 0 }, withoutTicket: [], older: 0, isStillReading: false, map: "read", stamp: "" } as unknown as PlantedTickets["list"],
    opened: {
      ...Object.fromEntries(rows.map((each) => [each.number, open(each)])),
      "T-12": open(ship, {
        asked: shop.shipAsked,
        mustNot: [{ kind: "place", place: concept("domains/customer"), changed: 0, widenedAt: null }] as OpenedTicket["mustNot"],
        doneWhen: ticket.doneWhen.map(([text, how]) => ({ text, met: how ? "met" : "not-checked", how: how || null, by: null, checkedAt: ago(5) })) as OpenedTicket["doneWhen"],
        did: [{ by: null, text: shop.did[0] }], decided: [{ by: null, text: shop.decided }],
        left: [left("L1", shop.leftOut, "left-out"), ...shop.notChecked.map((text, at) => left(`L${at + 2}`, text, "not-checked"))],
        changes: { kind: "read", total: 3, outside: 1, places: [
          { of: { kind: "scope", place: pay }, files: [changed("src/total.mjs", 2, 1), changed("src/total.test.mjs", 4)] },
          { of: { kind: "outside", place: { kind: "concept", concept: shop.coupons, note: "capabilities/coupon-redeem.md" } }, files: [changed("src/coupon.mjs", 1, 1)] },
        ] } as unknown as OpenedTicket["changes"],
      }),
    },
    without: { kind: "read", map: "read", work: [] } as unknown as PlantedTickets["without"],
    rule: { kind: "read", files: ["AGENTS.md"], havingIt: ["AGENTS.md"], isNew: false, seen: "seen", text: "" } as unknown as PlantedTickets["rule"],
    sessions: { status: "read", readSerial: 1, rows: [] } as unknown as PlantedTickets["sessions"],
    steps: { serial: 1, whole: true, gone: [], hands: [] } as unknown as PlantedTickets["steps"],
    asks: [],
  };
}

function reasonOf([title, lead, more]: readonly [string, string, string], at: number, lines: number, file: string): WikiChange {
  return {
    commit: createHash("sha1").update(title).digest("hex"), committedAt: ago(at === 0 ? 4 : (9 + at * 17) * 1_440), title, lead, paragraphs: [lead, more].filter(Boolean), lines, files: [{ path: file, lines }], moreFiles: 0,
  };
}

/** Git in the fix's own worktree, its three files not committed yet and one of them left out. */
async function openChanges(page: Page, { locale }: SiteShot) {
  await installShop(page, locale);
  const branch = (name: string, n: number, minutes: number, isCurrent = false) => branchLike(name, hashAt(n), { isCurrent, committedAt: ago(minutes) });
  const counted = (lines: GitFileLines, kind: GitLine["kind"]) => (lines.content.form === "lines" ? lines.content.lines.filter((each) => each.kind === kind).length : 0);
  await actingRepository(page, {
    rows: FIX_FILES.map((lines) => rowLike("src/app.ts", lines.path, { added: counted(lines, "added"), removed: counted(lines, "removed") })),
    refs: refsWith({
      head: { kind: "branch", name: FIX_BRANCH, hash: hashAt(90) },
      branches: [branch("main", 10, 600), branch(FIX_BRANCH, 90, 600, true), branch("feat/order-search", 91, 600), branch("feat/low-stock", 92, 600)],
    }),
    ownName: "Dana", lines: FIX_FILES,
  });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor();
  await page.locator('[data-testid="git-file-row"][data-path="src/coupon.mjs"]').getByRole("checkbox").click();
}

async function openTickets(page: Page, { locale, words }: SiteShot) {
  await installShop(page, locale);
  await fakeOperations(page, ticketFakes(shopTickets(words)).fakes);
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-tickets").click();
  await page.getByTestId("ticket-row-T-12").click();
}

async function openWiki(page: Page, { locale, words }: SiteShot) {
  await installShop(page, locale);
  const sizes = [96, 64, 41, 22];
  const reasons = words.reasons.map((each, at) => reasonOf(each, at, sizes[at]!, ["src/total.mjs", "src/coupon.mjs", "src/orders/history.mjs", "src/total.mjs"][at]!));
  const part = { kind: "concept", slug: "capabilities/shipping-fee" } as const;
  await fakeOperations(page, {
    wiki_recent: () => ({ kind: "read", recent: [{ part, change: reasons[0]! }], folders: [], isCut: false }),
    wiki_part: () => ({ kind: "read", lines: 236, filesUnread: 0, reasons, repairs: [], rest: [], restCount: 0, isCut: false }),
  });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-library").click();
  // A narrow window shows the titles alone until one is pressed.
  await page.getByTestId("wiki-title").first().click();
  await page.getByTestId("wiki-recent-change").click();
  await page.getByTestId("wiki-change-said").first().waitFor();
}

async function openHex(page: Page, { locale }: SiteShot) {
  await installShop(page, locale);
  await openMapOnApp(page, `/${locale}/topology/?view=hex&guides=off`);
  await page.getByTestId("topology-index-fold").click();
  await page.waitForTimeout(1_000);
  // Zero fits the whole board into the room the folded list left.
  await page.keyboard.press("0");
  await page.waitForTimeout(1_500);
}

/** The map's own probe, in pixels of its canvas (`use-topology-map-instrumentation.ts`). */
interface MapProbe {
  nodes: () => { id: string; x: number; y: number; radius: number }[];
  labels: () => { nodeId: string; text: string; minX: number; minY: number; maxX: number; maxY: number }[];
}
const MAP_CANVAS = '[data-testid="ontology-map-canvas"]';
/** Payments and the three parts whose notes depend on it. */
const PAYMENTS_AND_USERS = ["domain:payment", "domain:order", "domain:support", "domain:loyalty"];

/** Where Payments and its users stand in the window, their names included. */
export async function mapGroup(page: Page) {
  return page.evaluate(([canvas, ids]) => {
    const map = (window as unknown as { __atlasMap: MapProbe }).__atlasMap;
    const { left, top } = document.querySelector(canvas)!.getBoundingClientRect();
    const labels = map.labels();
    const discs = map.nodes().filter(({ id }) => ids.includes(id));
    const names = labels.filter(({ nodeId }) => ids.includes(nodeId));
    const xs = [...discs.flatMap(({ x, radius }) => [x - radius, x + radius]), ...names.flatMap(({ minX, maxX }) => [minX, maxX])];
    const ys = [...discs.flatMap(({ y, radius }) => [y - radius, y + radius]), ...names.flatMap(({ minY, maxY }) => [minY, maxY])];
    return {
      left: left + Math.min(...xs), right: left + Math.max(...xs), top: top + Math.min(...ys), bottom: top + Math.max(...ys),
      labels: labels.map(({ text, minX, minY, maxX, maxY }) => ({ text, x: left + minX, y: top + minY, width: maxX - minX, height: maxY - minY })),
    };
  }, [MAP_CANVAS, PAYMENTS_AND_USERS] as const);
}

/** The place of the canvas farthest from every disc, where a press takes hold of the map itself. */
const emptyPlace = (page: Page) => page.evaluate((canvas) => {
  const nodes = (window as unknown as { __atlasMap: MapProbe }).__atlasMap.nodes();
  const box = document.querySelector(canvas)!.getBoundingClientRect();
  let best = { x: 0, y: 0, room: 0 };
  for (let x = 200; x < 1_000; x += 40) for (let y = 120; y < 800; y += 40) {
    const room = Math.min(...nodes.map((node) => Math.hypot(node.x - x, node.y - y)));
    if (room > best.room) best = { x: box.left + x, y: box.top + y, room };
  }
  return best;
}, MAP_CANVAS);

/** How much of the narrow picture's room the four parts fill, and where their middle stands beside the open panel. */
const MAP_ROOM = { width: 480, height: 580 };
const MAP_MIDDLE = { x: 768, y: 500 };

async function drawBack(page: Page) {
  await page.mouse.move(MAP_MIDDLE.x, MAP_MIDDLE.y);
  for (let turns = 0; turns < 60; turns += 1) {
    const { left, right, top, bottom } = await mapGroup(page);
    if (right - left <= MAP_ROOM.width && bottom - top <= MAP_ROOM.height) return;
    await page.mouse.wheel(0, 40);
    await page.waitForTimeout(250);
  }
  throw new Error("the map does not draw back far enough to show who uses Payments");
}

async function dragToMiddle(page: Page) {
  const { left, right, top, bottom } = await mapGroup(page);
  const [x, y] = [MAP_MIDDLE.x - (left + right) / 2, MAP_MIDDLE.y - (top + bottom) / 2];
  // So short a drag is a press on the empty map, which lets go of Payments.
  if (Math.hypot(x, y) < 20) return;
  const from = await emptyPlace(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + x, from.y + y, { steps: 12 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.waitForTimeout(1_500);
}

/** Payments chosen on the map, which is then drawn back and dragged until the three parts that use it stand in view. */
async function openMap(page: Page, { locale, words }: SiteShot) {
  await installShop(page, locale);
  await keepMapProbe(page);
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.locator(MAP_CANVAS).waitFor();
  // The list's row chooses the part as a press on its disc does.
  await page.getByRole("treeitem", { name: words.shop.payments }).first().click();
  await page.getByTestId("topology-index-fold").click();
  await page.waitForTimeout(3_000);
  // A name is drawn once its disc is in view, so the second turn knows them all.
  for (let turn = 0; turn < 2; turn += 1) {
    await drawBack(page);
    await dragToMiddle(page);
  }
}

export const SITE_WINDOWS = {
  tickets: { size: { width: 1457, height: 760 }, open: openTickets },
  /** Narrower, so that what changed is near a phone's width, yet wide enough for the longest part's name. */
  ticketHalves: { size: { width: 1396, height: 860 }, open: openTickets },
  wiki: { size: { width: 1338, height: 760 }, open: openWiki },
  /** Narrower, so that a reason is as wide as a phone. */
  wikiNarrow: { size: { width: 560, height: 800 }, open: openWiki },
  changes: { size: { width: 1057, height: 640 }, open: openChanges },
  hex: { size: { width: 1336, height: 700 }, open: openHex },
  map: { size: { width: 1512, height: 1000 }, open: openMap },
} satisfies Record<string, SiteWindow>;
