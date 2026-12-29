import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "@playwright/test";

import type { LeftInTicket, OpenedTicket, TicketFile, TicketPlace, TicketRow } from "../../../../src/shared/contract/tickets";
import type { WikiChange } from "../../../../src/shared/contract/wiki";
import type { GitFileLines, GitLine } from "../../../../src/shared/lib/git/repository/changes";
import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime } from "../../../../tests/e2e/desktop-rail-arrival-harness";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { actingRepository } from "../../../../tests/e2e/git/acting-repository";
import { goToPlace } from "../../../../tests/e2e/git/git-bridge";
import { commitLike, rowLike } from "../../../../tests/e2e/git/repository-answers";
import { openMapOnApp } from "../../../../tests/e2e/map/open-map-on-app";
import { ticketFakes, type PlantedTickets } from "../../../../tests/e2e/tickets/ticket-fakes";
import { hashAt, treeCommit, treeWith, twigAt } from "../../../../tests/helpers/branch-tree";
import { branchLike, refsWith } from "../../../../tests/helpers/repository-refs";
import { appPage, CAPTURED_AT, settle, speakOf } from "./app-page";
import { SHOP_ROOT } from "./shop-work";
import { siteWordsOf, type SiteLocale, type SiteWords } from "./site-words";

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
    " export function total(items, coupon = 0) {", "   const subtotal = items.reduce((sum, item) => sum + item.price * item.count, 0);", "   const paid = subtotal - coupon;",
    "-  const shipping = «paid» >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "+  // The limit is held against the price before the coupon.", "+  const shipping = «subtotal» >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;", "   return paid + shipping;", " }",
  ]),
  gitFile("src/total.test.mjs", 18, [" });", "+", '+test("counts the price before the coupon", () => {', "+  assert.equal(total([{ price: 52_000, count: 1 }], 5_000), 47_000);", "+});"]),
  gitFile("src/coupon.mjs", 9, [" export function receipt(order) {", "-  const id = order.«id»;", "+  const id = order.«number»;", " }"]),
];

/** The windows the website's Overview shows, each a whole screen of the built app over the sample shop. */

export const SITE_WINDOW = { width: 1336, height: 860 };
const SAMPLES = path.resolve(import.meta.dirname, "../../../../samples");
const MINUTE_MS = 60_000;
const ago = (minutes: number) => new Date(CAPTURED_AT - minutes * MINUTE_MS).toISOString();

interface Shot { baseUrl: string; locale: SiteLocale; words: SiteWords }

/** The sample shop's notes by path, in the page's language where the sample is told in it. */
function shopNotes(locale: SiteLocale): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const folder of ["storefront", `storefront.${locale}`]) {
    const root = path.join(SAMPLES, folder);
    let entries;
    try { entries = readdirSync(root, { recursive: true, withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
      const file = path.join(entry.parentPath, entry.name);
      notes[path.relative(root, file)] = readFileSync(file, "utf8");
    }
  }
  return notes;
}

async function shopPage(browser: Browser, { baseUrl, locale }: Shot): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: 2, window: SITE_WINDOW });
  speakOf(page, [[DESKTOP_VAULT_ROOT, SHOP_ROOT]]);
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: shopNotes(locale) } });
  return page;
}

const concept = (slug: string): TicketPlace => ({ kind: "concept", concept: slug });
const changed = (file: string, added: number, removed = 0): TicketFile => ({ path: file, lines: { added, removed }, isCommitted: true, changedAt: null });
const left = (line: string, text: string, heading: LeftInTicket["heading"]): LeftInTicket =>
  ({ line, heading, by: null, about: text, text, settledBy: "agent", settled: null, alsoLeftBy: 0 }) as LeftInTicket;

function shopTickets({ tasks, ticket }: SiteWords): PlantedTickets {
  const row = (number: number, title: string, more: Partial<TicketRow>): TicketRow => ({
    number: `T-${number}`, title, state: "working", agentNow: "works", report: { kind: "not-given" }, agent: "claude-code", task: null, branch: null,
    writtenAt: ago(70), beganAt: ago(70), lastWordAt: ago(5), waitingSinceAt: null, landedAt: null, places: [], outside: 0, sharesWith: [], ...more,
  });
  const pay = concept("domains/payment");
  const lookup = concept("capabilities/order-lookup");
  const ship = row(12, tasks.ship, { state: "at-rest", agentNow: "nobody-seen", branch: "fix/free-shipping", beganAt: ago(22), lastWordAt: ago(4), places: [pay], outside: 1, report: { kind: "closed", closedAt: ago(4), left: 3 } });
  const rows = [
    row(13, tasks.refund, { state: "waits-for-you", agentNow: "waits-for-you", task: "task-13", branch: "feat/refund-order-number", waitingSinceAt: ago(2), places: [concept("capabilities/refund")] }),
    row(14, tasks.search, { branch: "feat/order-search", beganAt: ago(12), places: [lookup] }),
    row(15, tasks.stock, { branch: "feat/low-stock", beganAt: ago(1), places: [concept("capabilities/stock-tracking")] }),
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
        asked: ticket.asked,
        mustNot: [{ kind: "place", place: concept("domains/customer"), changed: 0, widenedAt: null }] as OpenedTicket["mustNot"],
        doneWhen: ticket.doneWhen.map(([text, how]) => ({ text, met: how ? "met" : "not-checked", how: how || null, by: null, checkedAt: ago(5) })) as OpenedTicket["doneWhen"],
        did: [{ by: null, text: ticket.did }], decided: [{ by: null, text: ticket.decided }],
        left: [left("L1", ticket.leftOut, "left-out"), ...ticket.notChecked.map((text, at) => left(`L${at + 2}`, text, "not-checked"))],
        changes: { kind: "read", total: 3, outside: 1, places: [
          { of: { kind: "scope", place: pay }, files: [changed("src/total.mjs", 2, 1), changed("src/total.test.mjs", 4)] },
          { of: { kind: "outside", place: { kind: "concept", concept: ticket.coupon, note: "capabilities/coupon-redeem.md" } }, files: [changed("src/coupon.mjs", 1, 1)] },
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
    shapes: Array.from({ length: lines }, (_, line) => [(line % 4) * 2, 20 + ((line * 7) % 50)]).flat(),
  };
}

/** Git over the shop: the fix lies uncommitted on its own branch, or committed beside main. */
async function openGit(page: Page, { locale, words }: Shot, place: "changes" | "history") {
    const subjects = words.history;
  const hash = (n: number) => createHash("sha1").update(`shop ${n}`).digest("hex");
  const isFix = (n: number) => n === 90;
  const commit = (n: number, at: number) => treeCommit(n, { shortHash: hash(n).slice(0, 10), subject: subjects[at]!, author: "Dana", isoTime: ago(isFix(n) ? 4 : 600 + at * 1_300) });
  const refs = refsWith({
    head: { kind: "branch", name: "main", hash: hashAt(10) },
    branches: [branchLike("main", hashAt(10), { isCurrent: true }), branchLike(FIX_BRANCH, hashAt(90)), branchLike("feat/order-search", hashAt(91)), branchLike("feat/low-stock", hashAt(92))],
  });
  const mine = [10, 11, 12, 13, 14, 15, 16, 17];
  const past = mine.map(commit);
  const branches = [90, 91, 92].map((n, at) => commit(n, mine.length + at));
  const counted = (lines: GitFileLines, kind: GitLine["kind"]) => (lines.content.form === "lines" ? lines.content.lines.filter((each) => each.kind === kind).length : 0);
  const fix = commitLike(hashAt(90), {
    ...branches[0]!, authorEmail: "dana@shop.example", body: words.fixBody, coAuthors: ["Claude"],
    paths: FIX_FILES.map((lines) => ({ path: lines.path, oldPath: null, change: "modified", added: counted(lines, "added"), removed: counted(lines, "removed"), secret: false })),
  });
  const repository = await actingRepository(page, {
    rows: place === "history" ? [] : FIX_FILES.map((lines) => rowLike("src/app.ts", lines.path, { added: counted(lines, "added"), removed: counted(lines, "removed") })),
    refs, commits: past, ownName: "Dana", histories: { [hashAt(90)]: [branches[0]!] }, opened: [fix, { ...fix, ...past[0]! }], lines: FIX_FILES,
    tree: () => treeWith({ checkedOut: "main", mine, commits: [...past, ...branches], below: 0, meets: null, more: false, places: [
      [{ kind: "mine", hash: hashAt(11) }, [twigAt(FIX_BRANCH, 90, 3)]], [{ kind: "mine", hash: hashAt(13) }, [twigAt("feat/order-search", 91, 2)]], [{ kind: "mine", hash: hashAt(14) }, [twigAt("feat/low-stock", 92, 1)]],
    ] }),
  });
  await fakeOperations(page, { merge_count: () => ({ here: { branch: "main", head: hashAt(10) }, commit: hashAt(90), commits: 1, leftFrom: "here", against: null }) });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor();
  if (place === "changes") return;
  repository.mergeLooks({ commits: 1, brings: { kind: "merge", files: 3, conflicts: { total: 1, names: ["src/total.mjs"] }, undecided: { total: 0, names: [] } } });
  await goToPlace(page, "history");
  await page.locator(`[data-testid="git-tree-row"][data-branch="${FIX_BRANCH}"]`).click();
  await page.getByText(words.fixBody).waitFor();
}

/** Holds the fix over main, its button still down. */
async function holdOverMain(page: Page) {
  const box = (await page.locator(`[data-testid="git-tree-row"][data-branch="${FIX_BRANCH}"]`).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + 40, { steps: 4 });
  const to = (await page.getByTestId("git-merge-target").boundingBox())!;
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 4 });
}

const WINDOWS = {
  async tickets(page: Page, { locale, words }: Shot) {
    await fakeOperations(page, ticketFakes(shopTickets(words)).fakes);
    await openMapOnApp(page, `/${locale}/topology/?guides=off`);
    await page.getByTestId("app-nav-rail-item-tickets").click();
    await page.getByTestId("ticket-row-T-12").click();
  },
  async wiki(page: Page, { locale, words }: Shot) {
    const sizes = [96, 64, 41, 22];
    const reasons = words.reasons.map((each, at) => reasonOf(each, at, sizes[at]!, ["src/total.mjs", "src/coupon.mjs", "src/orders/history.mjs", "src/total.mjs"][at]!));
    const part = { kind: "concept", slug: "capabilities/shipping-fee" } as const;
    await fakeOperations(page, {
      wiki_recent: () => ({ kind: "read", recent: [{ part, change: reasons[0]! }], folders: [], isCut: false }),
      wiki_part: () => ({ kind: "read", lines: 236, filesUnread: 0, reasons, repairs: [], rest: [], restCount: 0, isCut: false }),
    });
    await openMapOnApp(page, `/${locale}/topology/?guides=off`);
    await page.getByTestId("app-nav-rail-item-library").click();
    await page.getByTestId("wiki-recent-change").click();
    await page.getByTestId("wiki-change-said").first().waitFor();
  },
  async map(page: Page, { locale, words }: Shot) {
    await openMapOnApp(page, `/${locale}/topology/?guides=off`);
    await page.getByTestId("ontology-map-canvas").waitFor();
    // The list's row chooses the part as a press on its disc does.
    await page.getByRole("treeitem", { name: words.payments }).first().click();
    await page.getByTestId("topology-index-fold").click();
    await page.waitForTimeout(3_000);
  },
  async changes(page: Page, shot: Shot) {
    await openGit(page, shot, "changes");
    await page.locator('[data-testid="git-file-row"][data-path="src/coupon.mjs"]').getByRole("checkbox").click();
  },
  async merge(page: Page, shot: Shot) {
    await openGit(page, shot, "history");
    await holdOverMain(page);
    await page.waitForTimeout(500);
    return "held" as const;
  },
  async conflict(page: Page, shot: Shot) {
    await openGit(page, shot, "history");
    await holdOverMain(page);
    await page.mouse.up();
    await page.getByTestId("git-merge-question").waitFor();
    // The question fades in by the clock, which stands still in a picture.
    await page.waitForTimeout(300);
    await page.evaluate(() => document.getAnimations().forEach((each) => each.finish()));
    // Settling takes the focus away, which closes the question.
    return "held" as const;
  },
} satisfies Record<string, (page: Page, shot: Shot) => Promise<"held" | void>>;

export type SiteWindow = keyof typeof WINDOWS;
export const SITE_WINDOWS = Object.keys(WINDOWS) as SiteWindow[];

/** One window of the built app at `baseUrl` as a picture; a held pointer stays where the act put it. */
export async function shootSiteWindow(browser: Browser, name: SiteWindow, shot: Omit<Shot, "words">): Promise<Buffer> {
  const whole = { ...shot, words: siteWordsOf(shot.locale) };
  const page = await shopPage(browser, whole);
  try {
    const held = await WINDOWS[name](page, whole);
    if (held !== "held") await settle(page);
    return await page.screenshot();
  } finally {
    await page.context().close();
  }
}
