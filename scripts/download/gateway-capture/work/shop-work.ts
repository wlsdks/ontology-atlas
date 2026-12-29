import type { AgentStanding, ReportLine, TalkView, TaskAsk, TaskEnd } from "../../../../src/shared/contract/task-asks";
import type { AccountRow } from "../../../../src/shared/lib/agent-accounts/agent-accounts-link";
import type { StartedWorkChangesOutput } from "../../../../src/shared/contract/work-changes";
import { monitorWorld, type SampleSession } from "../../../../tests/e2e/monitor-sessions-fixture";
import { fileIn, rowsOf, SHOP_TEXTS, TOTAL } from "../../../../tests/e2e/work-file-fixture";
import { inAtlas, taskOf } from "../../../../tests/e2e/work-screen-fixture";
import type { OpenOptions, Activity, Row } from "../../../../tests/e2e/work-status-bridge";
import { shopTalk, step, stepBody } from "../../../../tests/e2e/work-talk-fixture";

import { CAPTURED_AT } from "./app-page";
import { siteWordsOf } from "./site-words";
import type { CaptureLocale, CaptureWords } from "./words";

type ShopTask = "ship" | "refund" | "search" | "stock";

export const SHOP_ROOT = "/Users/dana/dev/shop";
const MAIL_COMMAND = "node scripts/send-mail.mjs refund --to test@shop.example";
const SEARCH_TESTS = "pnpm vitest run src/orders";
const STOCK_SEARCH = "rg -n stock src";
const COMMIT = "a".repeat(40);
const FINISHED_AGO_S = 240;

/** What the Mac says of itself, in the bar at the foot of a window and on This computer. */
export const SHOP_MAC = { memoryUsedBytes: 21 * 1024 ** 3, memoryTotalBytes: 36 * 1024 ** 3, pressure: "normal", cpuCores: 5.2, coreCount: 12, gpuPercent: 8, loadAverage1: 4.6 } as const;

const HOUR_MS = 3_600_000;

/** The two Claude accounts of the shop: the terminal's, where its tasks run, and the one new tasks open on. */
export function shopAccounts(locale: CaptureLocale): AccountRow[] {
  const { work, own } = siteWordsOf(locale);
  const limit = (percent: number, hours: number) => ({ percent, resetsAt: CAPTURED_AT + hours * HOUR_MS });
  const account = (id: string, name: string, address: string, five: number, week: number, opensNewTasks: boolean): AccountRow => ({
    id, name, address, folder: id === "computer" ? null : `/Users/dana/.claude-${id}`, shellDecides: false, isSignedOut: false, folderIsThere: true, opensNewTasks, usedIn: [],
    usage: { is: "figures", fiveHour: limit(five, 2), weekly: limit(week, 76), readAt: CAPTURED_AT - 60_000 },
  });
  return [account("computer", work, "dana@shop.example", 62, 38, false), account("own", own, "dana@mail.example", 14, 9, true)];
}

export interface ShopWork {
  rows: Row[];
  activity: Activity;
  options: OpenOptions;
}

type TalkLine = TalkView["lines"][number];

/** Four tasks in a small online store: one finished with a report, one that waits for an answer, two that run. */
export function shopWork(locale: CaptureLocale, words: CaptureWords["shop"], now: number, isShipDone = true): ShopWork {
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  const runs = (command: string, startedAgoS: number) => [{ words: command.split(" "), startedAgoS, endedAgoS: null }];
  const samples: SampleSession[] = [
    inAtlas({ branch: "fix/free-shipping", pid: 501, name: words.ship, state: isShipDone ? "replied" : "working", steps: isShipDone ? [{ words: ["pnpm", "test"], startedAgoS: 300, endedAgoS: 200 }] : runs("pnpm test", 12) }),
    inAtlas({
      branch: "feat/refund-order-number", pid: 502, name: words.refund, state: "waitingApproval",
      steps: runs(MAIL_COMMAND, 100),
    }),
    inAtlas({ branch: "feat/order-search", pid: 503, name: words.search, state: "working", steps: runs(SEARCH_TESTS, 38) }),
    inAtlas({ branch: "feat/low-stock", pid: 504, name: words.stock, state: "working", steps: runs(STOCK_SEARCH, 6) }),
  ];
  const world = monitorWorld(now, samples, SHOP_ROOT);
  const tasks = samples.map((sample) => ({ ...taskOf(now, sample), repository: SHOP_ROOT, folder: `${SHOP_ROOT}/.claude/worktrees/${sample.branch.replaceAll("/", "-")}` }));
  const [ship, refund, search] = tasks.map(({ id }) => id) as [string, string, string];
  const ask: TaskAsk = {
    id: "ask-1", task: refund, terminal: "terminal-502", askedAt: ago(100), elsewhere: null,
    what: { kind: "command", command: MAIL_COMMAND, description: words.refundWhy, inBackground: false, limitMs: null, others: [] },
  };
  const standings: AgentStanding[] = tasks.map((task, index) => ({
    task: task.id, terminal: `terminal-${501 + index}`, hears: "yes",
    stands: task.id === ship ? (isShipDone ? "answered" : "works") : task.id === refund ? "asks" : "works",
    turnEndedAt: task.id === ship && isShipDone ? ago(FINISHED_AGO_S) : null,
  }));
  const talks = talksOf(locale, words, now);
  const refundTalk: TalkView = {
    ...talks.refund,
    asks: [{ id: ask.id, askedAt: ask.askedAt, answerable: "here", step: null, helper: null, elsewhere: null, tool: "Bash", isAtlas: false, what: ask.what, offers: [] }],
  };
  return {
    rows: world.rows,
    activity: world.activity,
    options: {
      system: "macos", root: SHOP_ROOT, sessions: world.sessions, tasks, standings,
      asks: [ask],
      ends: isShipDone ? [endOf(ship, words, now)] : [],
      changes: changesOfShop(ship, search, words),
      files: SHOP_TEXTS,
      talks: { "terminal-501": isShipDone ? talks.ship : stillAtWork(talks.ship, now), "terminal-502": refundTalk, "terminal-503": talks.search, "terminal-504": talks.stock },
      load: {
        status: "read", sessions: {}, ports: null, outsidePrograms: null, weights: [],
        mac: SHOP_MAC,
      },
    },
  };
}

function endOf(task: string, words: CaptureWords["shop"], now: number): TaskEnd {
  const line = (text: string, names: ReportLine["names"] = []): ReportLine => ({ text, names });
  const told = (lines: ReportLine[]) => ({ kind: "told" as const, lines });
  return {
    task, report: "yes",
    came: {
      settled: "not", since: "nothing", lastEnded: null, id: "e1", at: new Date(now - FINISHED_AGO_S * 1000).toISOString(), how: { kind: "at-rest", stillRuns: "nothing" },
      told: {
        kind: "report",
        report: {
          leftOut: told([line(words.leftOut, [{ kind: "file", path: "src/orders/history.mjs" }])]),
          notChecked: told(words.notChecked.map((text) => line(text))),
          decided: told([line(words.decided)]),
          did: told(words.did.map((text) => line(text))),
          whole: "yes",
        },
      },
    },
  };
}

const COUPON = rowsOf([" export function receipt(order) {", "-  const id = order.id;", "+  const id = order.number;", " }"]);
const TOTAL_TESTS = rowsOf([' test("ships free over the limit", () => {', " });", "+", '+test("counts the price before the coupon", () => {', "+  assert.equal(total([{ price: 52000, count: 1 }], 5000), 47000);", "+});"]);
const ORDER_LIST = rowsOf([
  " export function search(orders, text) {", "-  return orders.filter((order) => order.number === text);", '+  const digits = text.replaceAll("-", "");',
  "+  return orders.filter((order) => order.number === text || order.phone === digits);", " }",
]);
const SHOWN_TOTAL = rowsOf([" export function shown(order) {", "-  return total(order.lines);", "+  return total(order.lines, order.coupon);", " }"]);

function changesOfShop(ship: string, search: string, words: CaptureWords["shop"]): StartedWorkChangesOutput {
  const concept = (name: string) => ({ kind: "concept" as const, concept: name, note: name });
  const shipFiles = [fileIn("src/total.mjs", TOTAL, { place: 0 }), fileIn("src/total.test.mjs", TOTAL_TESTS, { place: 0 }), fileIn("src/coupon.mjs", COUPON, { place: 1 })];
  const searchFiles = [fileIn("src/orders/list.mjs", ORDER_LIST, { place: 0 }), fileIn("src/shown.mjs", SHOWN_TOTAL, { place: 1 })];
  const totalOf = (files: typeof shipFiles) => {
    const sum = (of: "added" | "removed") => files.reduce((all, { lines }) => all + (lines.kind === "counted" ? lines[of] : 0), 0);
    return { files: files.length, added: sum("added"), removed: sum("removed"), extent: "whole" as const };
  };
  return {
    kind: "read", map: "not-asked",
    tasks: [
      { task: ship, read: { kind: "read", since: COMMIT, total: totalOf(shipFiles), landed: "not-seen", files: shipFiles, places: [
        { of: concept(words.payments), sharedWith: [{ task: search, shares: { kind: "part" } }] },
        { of: concept(words.coupons), sharedWith: [] },
      ] } },
      { task: search, read: { kind: "read", since: COMMIT, total: totalOf(searchFiles), landed: "not-seen", files: searchFiles, places: [
        { of: concept(words.orders), sharedWith: [] },
        { of: concept(words.payments), sharedWith: [{ task: ship, shares: { kind: "part" } }] },
      ] } },
    ],
  };
}

function talksOf(locale: CaptureLocale, words: CaptureWords["shop"], now: number): Record<ShopTask, TalkView> {
  const base = shopTalk(locale, now);
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  const line = (id: string, body: TalkLine["body"], agoS: number): TalkLine => ({ id, turn: "one", saidAt: ago(agoS), body });
  const did = (id: string, tool: string, does: "read" | "change" | "run", about: string, agoS: number, changed: { added: number; removed: number } | null = null) =>
    line(id, stepBody(step(tool, does, about, { changed }), "done", ago(agoS), ago(agoS - 1)), agoS);
  const running = (command: string) => line("live", stepBody(step("Bash", "run", command), "runs", ago(3), null), 3);
  const asked = (text: string, agoS: number) => line("p1", { kind: "person", text, added: null, written: "elsewhere" }, agoS);
  const said = (id: string, text: string, agoS: number) => line(id, { kind: "words", text, heard: { kind: "whole" } }, agoS);
  const open = (lines: TalkLine[], stands: "asks" | "works", startedAgoS: number, sums = { files: 0, added: 0, removed: 0 }): TalkView => ({
    ...base, lines, stands, lastHeardAt: ago(3),
    turns: [{ ...base.turns[0]!, startedAt: ago(startedAgoS), askedAt: ago(startedAgoS), endedAt: null, ended: null, ...sums }],
  });

  const refundLines = [
    asked(words.refundAsked, 400), said("w1", words.refundBegins, 380), did("s1", "Read", "read", "src/mail/refund.mjs", 370), did("s2", "Read", "read", "src/orders/order.mjs", 360),
    did("s3", "Edit", "change", "src/mail/refund.mjs", 340, { added: 1, removed: 1 }),
  ];

  return {
    ship: finishedShip(base, words, ago(FINISHED_AGO_S)),
    refund: open(refundLines, "asks", 400, { files: 1, added: 1, removed: 1 }),
    search: open([
      asked(words.searchAsked, 700), said("w1", words.searchBegins, 690), did("s1", "Read", "read", "src/orders/list.mjs", 680),
      did("s2", "Edit", "change", "src/orders/list.mjs", 600, { added: 2, removed: 1 }), did("s3", "Edit", "change", "src/shown.mjs", 500, { added: 1, removed: 1 }), running(SEARCH_TESTS),
    ], "works", 700, { files: 2, added: 3, removed: 2 }),
    stock: open([asked(words.stockAsked, 60), said("w1", words.stockBegins, 50), running(STOCK_SEARCH)], "works", 60),
  };
}

/** The same conversation before its last words: the tests run. */
function stillAtWork(ship: TalkView, now: number): TalkView {
  const ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
  const lines = ship.lines.filter(({ id }) => id !== "w3");
  return {
    ...ship, stands: "works", lastHeardAt: ago(3),
    lines: [...lines, { id: "live", turn: "one", saidAt: ago(12), body: stepBody(step("Bash", "run", "pnpm test"), "runs", ago(12), null) }],
    turns: [{ ...ship.turns[0]!, endedAt: null, ended: null }],
  };
}

/** The first turn of the specs' own conversation, with this store's request, last words and three changed files. */
function finishedShip(base: TalkView, words: CaptureWords["shop"], endedAt: string): TalkView {
  const changed = (each: TalkLine, id: string, file: string, lines: { added: number; removed: number }): TalkLine =>
    ({ ...each, id, body: stepBody(step("Edit", "change", file, { changed: lines }), "done", each.saidAt, each.saidAt) });
  const lines = base.lines.filter(({ turn, id }) => turn === "one" && !["w1", "w2", "s6x"].includes(id)).flatMap((each): TalkLine[] => {
    if (each.body.kind === "person") return [{ ...each, body: { ...each.body, text: words.shipAsked } }];
    if (each.id === "w3") return [{ ...each, body: { kind: "words", text: words.shipDone, heard: { kind: "whole" } } }];
    if (each.id === "s6") return [changed(each, "s6", "src/total.test.mjs", { added: 4, removed: 0 }), changed(each, "s6b", "src/coupon.mjs", { added: 1, removed: 1 })];
    return [each];
  });
  return { ...base, stands: "answered", lines, turns: [{ ...base.turns[0]!, files: 3, added: 7, removed: 2, endedAt }], lastHeardAt: endedAt };
}
