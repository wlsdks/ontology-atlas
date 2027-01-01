import type { AgentStanding, ReportLine, TaskAsk, TaskEnd } from "../../../../src/shared/contract/task-asks";
import type { OpenedTicket, TicketRow } from "../../../../src/shared/contract/tickets";
import type { StartedWorkChangesOutput } from "../../../../src/shared/contract/work-changes";
import type { AccountRow } from "../../../../src/shared/lib/agent-accounts/agent-accounts-link";
import type { StartedTask } from "../../../../src/shared/lib/started-work/started-work-link";
import { monitorWorld, type SampleSession } from "../../../../tests/e2e/monitor-sessions-fixture";
import { fileIn } from "../../../../tests/e2e/work-file-fixture";
import { inAtlas, taskOf } from "../../../../tests/e2e/work-screen-fixture";
import type { Activity, OpenOptions, Row, StepFixture } from "../../../../tests/e2e/work-status-bridge";
import { CAPTURED_AT } from "../work/app-page";
import { SHOP_MAC, SHOP_ROOT, shopAccounts } from "../work/shop-work";
import type { CaptureLocale } from "../work/words";
import { branchOf, type StoryWords } from "./story-words";

/** The made-up shop at one moment of the story the website tells: its tasks, what each does, and what it left. */

export type ShopTask = keyof StoryWords["tasks"];
/** How far the free shipping fix is; `null` before it is handed over. */
export type ShipStage = "reads" | "searches" | "edits" | "tests" | "finished" | "goesOn" | null;
/** What the refund mail's agent does: it tests, asks to send a mail, or sends it. */
export type RefundStage = "tests" | "asks" | "sends";
export interface ShopMoment { ship: ShipStage; refund: RefundStage; hasPhotos?: true; doesStockAsk?: true; /** One of the tasks runs on the person's own account. */ isStockOwn?: true }

export const SEND_MAIL = "node scripts/send-mail.mjs refund --to test@shop.example";
const LIST_LOW_STOCK = "node scripts/find-low-stock.mjs --write";
export const HISTORY_FILE = "src/history.mjs";
const PIDS: Record<ShopTask, number> = { ship: 501, refund: 502, search: 503, stock: 504, photos: 505 };
/** The newest start stands on top of the app's list. */
const STARTED_FIRST: readonly ShopTask[] = ["refund", "search", "stock", "ship", "photos"];
const FINISHED_AGO_S = 5;
const HOUR_MS = 3_600_000;
const COMMIT = "a".repeat(40);

const ago = (seconds: number) => new Date(CAPTURED_AT - seconds * 1000).toISOString();
export const terminalOf = (task: ShopTask) => `terminal-${PIDS[task]}`;

/** The person's own account, which new tasks open on, and the company's, on which the shop's tasks run. */
export function storyAccounts(locale: CaptureLocale, { accounts }: StoryWords): AccountRow[] {
  const [work, own] = shopAccounts(locale) as [AccountRow, AccountRow];
  return [
    { ...own, id: "computer", name: accounts.own, folder: null, opensNewTasks: true },
    { ...work, id: "company", name: accounts.work, folder: "/Users/dana/.claude-company", opensNewTasks: false },
  ];
}

const runs = (command: string, startedAgoS: number, more: Partial<StepFixture> = {}): StepFixture => ({ words: command.split(" "), startedAgoS, endedAgoS: null, ...more });
const reads = (file: string, startedAgoS: number) => runs(file, startedAgoS, { tool: "Read" });

const SHIP_STEP: Record<Exclude<ShipStage, null>, StepFixture> = {
  reads: reads("src/total.mjs", 3),
  searches: runs("rg -n FREE_SHIPPING_OVER src", 3),
  edits: runs("src/total.mjs", 3, { tool: "Edit" }),
  tests: runs("pnpm test", 3),
  finished: { ...runs("pnpm test", 30), endedAgoS: 20 },
  "goesOn": reads(HISTORY_FILE, 2),
};

function samplesOf({ ship, refund, hasPhotos, doesStockAsk }: ShopMoment, words: StoryWords): Partial<Record<ShopTask, SampleSession>> {
  const sample = (task: ShopTask, step: StepFixture, more: Partial<SampleSession> = {}) =>
    inAtlas({ branch: branchOf(words.tasks[task].title), pid: PIDS[task], name: words.tasks[task].title, state: "working", steps: [step], ...more });
  const helpers: SampleSession["subagents"] = [
    { type: "implementer", number: 2, task: words.refund.helpers[0]!, startedAgoS: 70, steps: [runs("pnpm test src/mail/refund.test.mjs", 12, { kind: "test" })] },
    { type: "implementer", number: 3, task: words.refund.helpers[1]!, startedAgoS: 62, steps: [reads(words.refund.otherMail, 4)] },
  ];
  return {
    ...(ship && { ship: sample("ship", SHIP_STEP[ship], ship === "finished" ? { state: "replied" } : {}) }),
    refund: refund === "tests" ? sample("refund", runs("pnpm test src/mail", 20)) : sample("refund", runs(SEND_MAIL, 100), { state: refund === "asks" ? "waitingApproval" : "working", subagents: helpers }),
    search: sample("search", runs("pnpm test src/orders", 38)),
    stock: doesStockAsk ? sample("stock", runs(LIST_LOW_STOCK, 20), { state: "waitingApproval" }) : sample("stock", runs("rg -n stock src", 6)),
    ...(hasPhotos && { photos: sample("photos", reads("src/reviews.mjs", 2)) }),
  };
}

/** A file with so many lines more and less, whose text no picture opens. */
const changedFile = (path: string, place: number, added: number, removed = 0) => fileIn(path, [], { place, lines: { kind: "counted", added, removed } });

function changesOf({ ship, hasPhotos }: ShopMoment, words: StoryWords): StartedWorkChangesOutput {
  const part = (name: string) => ({ kind: "concept" as const, concept: name, note: name });
  const idOf = (task: ShopTask) => branchOf(words.tasks[task].title);
  const read = (task: ShopTask, files: ReturnType<typeof changedFile>[], places: { of: ReturnType<typeof part>; sharedWith: { task: string; shares: { kind: "part" } }[] }[]) => {
    const sum = (of: "added" | "removed") => files.reduce((all, { lines }) => all + (lines.kind === "counted" ? lines[of] : 0), 0);
    return { task: idOf(task), read: { kind: "read" as const, since: COMMIT, total: { files: files.length, added: sum("added"), removed: sum("removed"), extent: "whole" as const }, uncommitted: null, landed: "not-seen" as const, files, places } };
  };
  const { payments, orders, refunds } = words.parts;
  const shipFiles = [changedFile("src/total.test.mjs", 0, 4), changedFile("src/total.mjs", 0, 2, 1)].slice(ship === "edits" ? 1 : 0);
  const hasShipChanged = ship !== null && ship !== "reads" && ship !== "searches";
  const alsoChangedBy = (task: ShopTask) => (hasShipChanged ? [{ task: idOf(task), shares: { kind: "part" as const } }] : []);
  return {
    kind: "read", map: "not-asked",
    tasks: [
      ...(ship ? [read("ship", hasShipChanged ? shipFiles : [], hasShipChanged ? [{ of: part(payments), sharedWith: alsoChangedBy("search") }] : [])] : []),
      read("search", [changedFile("src/orders/list.mjs", 0, 2, 1), changedFile("src/orders/list.test.mjs", 0, 4), changedFile("src/shown.mjs", 1, 1, 1)], [
        { of: part(orders), sharedWith: [] },
        { of: part(payments), sharedWith: alsoChangedBy("ship") },
      ]),
      read("refund", [changedFile("src/mail/refund.mjs", 0, 1, 1)], [{ of: part(refunds), sharedWith: [] }]),
      read("stock", [], []),
      ...(hasPhotos ? [read("photos", [], [])] : []),
    ],
  };
}

/** The finished fix's own report: what it left out and what it did not check. */
function endOfShip(task: string, { ship }: StoryWords): TaskEnd {
  const line = (text: string, names: ReportLine["names"] = []): ReportLine => ({ text, names });
  const told = (...lines: ReportLine[]) => ({ kind: "told" as const, lines });
  return {
    task, report: "yes", checks: null,
    came: {
      settled: "not", since: "nothing", lastEnded: null, id: "e1", at: ago(FINISHED_AGO_S), how: { kind: "at-rest", stillRuns: "nothing" },
      told: { kind: "report", report: {
        leftOut: told(line(`${ship.leftOut} \`${HISTORY_FILE}\``, [{ kind: "file", path: HISTORY_FILE }])), notChecked: told(line(ship.notChecked)), decided: { kind: "said-none" }, did: told(...ship.did.map((text) => line(text))), whole: "yes",
      } },
    },
  };
}

export interface Shop { rows: Row[]; activity: Activity; options: OpenOptions }

export function shopAt(moment: ShopMoment, locale: CaptureLocale, words: StoryWords): Shop {
  const samples = samplesOf(moment, words);
  const present = STARTED_FIRST.filter((task) => samples[task]);
  const world = monitorWorld(CAPTURED_AT, present.map((task) => samples[task]!), SHOP_ROOT);
  const [own, company] = storyAccounts(locale, words) as [AccountRow, AccountRow];
  const tasks = present.map((task, index): StartedTask => {
    const sample = samples[task]!;
    const account = task === "stock" && moment.isStockOwn ? own : company;
    return taskOf(CAPTURED_AT, sample, {
      repository: SHOP_ROOT, folder: `${SHOP_ROOT}/.claude/worktrees/${sample.branch}`, startedAt: CAPTURED_AT - (present.length - index) * HOUR_MS / 4,
      account: { id: account.id, name: account.name!, folder: account.folder ?? "/Users/dana/.claude", folderIsThere: true, conversation: "there", check: null },
    });
  });
  // The fixture names a worktree by the Latin letters of its branch, which a Korean one does not have.
  const rows = world.rows.map((row) => (row.mainCheckout ? row : { ...row, path: `${SHOP_ROOT}/.claude/worktrees/${row.branch}` }));
  const standsOf = (task: ShopTask): AgentStanding["stands"] => (task === "ship" && moment.ship === "finished" ? "answered" : (task === "refund" && moment.refund === "asks") || (task === "stock" && moment.doesStockAsk) ? "asks" : "works");
  const askOf = (id: string, task: ShopTask, command: string, description: string, secondsAgo: number): TaskAsk => ({
    id, task: branchOf(words.tasks[task].title), terminal: terminalOf(task), askedAt: ago(secondsAgo), elsewhere: null,
    what: { kind: "command", command, description, inBackground: false, limitMs: null, others: [] },
  });
  const asks = [
    ...(moment.refund === "asks" ? [askOf("ask-1", "refund", SEND_MAIL, words.refund.why, 100)] : []),
    ...(moment.doesStockAsk ? [askOf("ask-2", "stock", LIST_LOW_STOCK, words.stock.why, 20)] : []),
  ];
  const hasEnded = moment.ship === "finished" || moment.ship === "goesOn";
  return {
    rows, activity: world.activity,
    options: {
      system: "macos", root: SHOP_ROOT, over: true, sessions: world.sessions, tasks, asks,
      standings: present.map((task, index) => ({ task: tasks[index]!.id, terminal: terminalOf(task), hears: "yes" as const, stands: standsOf(task), turnEndedAt: standsOf(task) === "answered" ? ago(FINISHED_AGO_S) : null })),
      ends: hasEnded ? [endOfShip(branchOf(words.tasks.ship.title), words)] : [],
      changes: changesOf(moment, words), accounts: storyAccounts(locale, words),
      load: { status: "read", sessions: {}, ports: null, outsidePrograms: null, weights: [], mac: SHOP_MAC },
    },
  };
}

const PAST = [{ number: "T-14", hoursAgo: 20 }, { number: "T-12", hoursAgo: 46 }, { number: "T-11", hoursAgo: 70 }, { number: "T-9", hoursAgo: 122 }] as const;

/** The work main already has, which the screen for a new task lists under its box. */
export function pastWork({ past }: StoryWords) {
  const rows = PAST.map(({ number, hoursAgo }, index): TicketRow => {
    const landedAt = ago(hoursAgo * 3_600);
    const beganAt = ago((hoursAgo + 3) * 3_600);
    return {
      number, title: past[index]!, state: "merged", agentNow: "not-known", report: { kind: "closed", closedAt: landedAt, left: 0 }, agent: null, task: null, branch: branchOf(past[index]!),
      writtenAt: beganAt, beganAt, lastWordAt: landedAt, waitingSinceAt: null, landedAt, places: [], outside: null, sharesWith: [],
    } as TicketRow;
  });
  const opened = (row: TicketRow) => ({
    kind: "open" as const,
    ticket: {
      row, writtenBy: "person", asked: row.title, askedIs: "their-words", folder: null, sessionPlace: null, wentOn: [], mayChange: [], widened: [], mustNot: [], doneWhen: [], found: [], did: [], decided: [], left: [], from: [],
      commits: { base: null, newest: null, newestAt: null, landed: null, made: [] }, changes: { kind: "not-taken" }, map: null, markdown: row.title, path: `/tickets/${row.number}.md`,
    } as unknown as OpenedTicket,
  });
  return {
    tickets_list: () => ({ kind: "read" as const, rows: rows.map((row) => ({ kind: "ticket" as const, row })), stamp: "s1", hasMore: false, isStillReading: false }) as never,
    tickets_stamp: () => ({ stamp: "s1" }) as never,
    ticket_open: ({ number }: { number: string }) => opened(rows.find((row) => row.number === number)!) as never,
  };
}
