import type { LeftInTicket, OpenedTicket, PlaceOf, TicketFile, TicketPlace, TicketRow } from "../../../src/shared/contract/tickets";
import type { AgentStep, StepKind, TrailStep } from "../../../src/shared/contract/work-status";
import { outsideAnswers } from "./outside-answers";
import type { PlantedTickets } from "./ticket-fakes";

const concept = (slug: string): TicketPlace => ({ kind: "concept", concept: slug });
const owned = (slug: string, title: string): PlaceOf => ({ kind: "concept", concept: title, note: `${slug}.md` });
const file = (path: string, added: number, removed = 0): TicketFile => ({ path, lines: { added, removed }, isCommitted: true, changedAt: null });
/** One the disk has and no commit yet. */
const fresh = (path: string, added: number, removed: number, changedAt: string): TicketFile => ({ path, lines: { added, removed }, isCommitted: false, changedAt });
const left = (line: string, text: string, patch: Partial<LeftInTicket> = {}): LeftInTicket => ({ line, heading: "not-checked", by: null, about: text, text, settledBy: "agent", settled: null, alsoLeftBy: 0, ...patch });

export interface Did {
  /** How long ago it began. */
  minutes: number;
  /** `null` while it runs. */
  tookS: number | null;
  tool: string;
  words: string;
  /** What the agent wrote, where the words of the step leave something of it out. */
  full?: string;
  kind: StepKind | null;
  failed: boolean;
}

/** The last eight steps of an agent, whose whole commands the row of its session tells. */
const TOLD_WHOLE = 8;

/** What one agent did, the oldest first, as the two reads tell it: its trail, and the last steps in the row of its session. */
export function stepsDone(nowMs: number, done: readonly Did[]): Pick<PlantedTickets, "sessions" | "steps"> {
  const steps = done.map(({ minutes, tookS, tool, words, full = words, kind, failed }, seq) => {
    const startedAtMs = nowMs - minutes * 60_000;
    return { full: tool === "Bash" ? full : null, step: { seq, tool, line: { words: words.split(" "), description: null, scriptLines: null, kind }, startedAtMs, endedAtMs: tookS === null ? null : startedAtMs + tookS * 1_000, failed, behind: null, endIsProof: false } satisfies TrailStep };
  });
  const recent = steps.slice(-TOLD_WHOLE).map(({ full, step: { seq: _seq, behind: _behind, endIsProof: _endIsProof, line, ...step } }): AgentStep => ({ ...step, line: { ...line, full } }));
  return {
    sessions: { status: "read", readSerial: 1, rows: [{ worktreeId: "shop", pid: 2301, state: "working", steps: { recent, background: [], question: null, contextTokens: null } }] },
    steps: { serial: 1, whole: true, gone: [], hands: [{ pid: 2301, subagent: null, knownSinceMs: 0, firstSeq: 0, steps: steps.map(({ step }) => step) }] },
  };
}

/** A few days of tickets in the sample shop: one of each state, and one of them opened whole. */
export function shopTickets(nowMs: number): PlantedTickets {
  const ago = (minutes: number) => new Date(nowMs - minutes * 60_000).toISOString();
  const row = (number: number, title: string, patch: Partial<TicketRow> = {}): TicketRow => ({
    number: `T-${number}`, title, state: "working", agentNow: "works", report: { kind: "not-given" }, agent: "claude-code", task: null, branch: `feat/shop-${number}`,
    writtenAt: ago(70), beganAt: ago(70), lastWordAt: ago(5), waitingSinceAt: null, landedAt: null, places: [], outside: 0, sharesWith: [], ...patch,
  });
  const merged = (number: number, title: string, minutes: number, stillLeft: number) => row(number, title, { state: "merged", agentNow: "nobody-seen", beganAt: ago(minutes + 90), landedAt: ago(minutes), report: { kind: "closed", closedAt: ago(minutes + 4), left: stillLeft } });
  const open = (of: TicketRow, patch: Partial<OpenedTicket> = {}) => ({
    kind: "open" as const,
    ticket: {
      row: of, writtenBy: "agent" as const, asked: of.title, askedIs: "their-words" as const, folder: "/shop", sessionPlace: { repositoryPath: "/shop", worktree: "shop" }, wentOn: [], mayChange: of.places, widened: [], mustNot: [], doneWhen: [], found: [], did: [], decided: [], from: [], settles: null, isLineAwaited: false, left: [],
      commits: { base: null, newest: null, newestAt: null, landed: null, made: [] },
      changes: { kind: "read" as const, total: 0, outside: 0, places: of.places.map((place) => ({ of: { kind: "scope" as const, place }, files: [] })) },
      map: "read" as const, markdown: "", path: `/shop/.git/ontology-atlas/tickets/${of.number}.md`, ...patch,
    } satisfies OpenedTicket,
  });

  const waiting = row(24, "Give the points back when an order is cancelled in part", { state: "waits-for-you", agentNow: "waits-for-you", task: "task-24", waitingSinceAt: ago(4), places: [concept("capabilities/order-partial-cancel"), concept("capabilities/points-redemption")], outside: 1 });
  const spec: TicketPlace = { kind: "path", path: "docs/specs/2026-06-02-a-reservation-is-held-while-the-buyer-pays.md" };
  const working = row(23, "Hold a reservation for ten minutes at checkout", { beganAt: ago(52), places: [concept("capabilities/checkout"), spec] });
  const did = (minutes: number, tookS: number | null, tool: string, words: string, patch: Partial<Did> = {}): Did => ({ minutes, tookS, tool, words, kind: null, failed: false, ...patch });
  const TEST = "pnpm vitest run src/checkout/hold.test.ts";
  /** The first ones are older than the last eight, whose whole commands alone a session tells. */
  const steps = stepsDone(nowMs, [
    did(14.6, 9, "Read", "checkout.ts"), did(14.2, 14, "Read", "cart.ts"), did(13.7, 6, "Grep", "reservation"), did(13.3, 22, "Read", "stock.ts"), did(13, 3, "Bash", "git log --oneline -5"), did(12.4, 5, "Read", "clock.ts"),
    did(12, 5, "Write", "hold.ts"), did(11.4, 5, "Edit", "checkout.ts"), did(10.6, 5, "Write", "hold.test.ts"), did(10.1, 42, "Bash", TEST, { kind: "test", failed: true }), did(9.6, 4, "Bash", "git diff --stat"), did(9.1, 8, "Read", "clock.ts"),
    did(9, 6, "Bash", "pnpm lint", { kind: "lint" }), did(8.4, 5, "Edit", "hold.ts"), did(7.8, 5, "Edit", "hold.ts"), did(7.2, 40, "Bash", TEST, { kind: "test", failed: true }), did(6.3, 6, "Read", "stock.ts"), did(5.5, 5, "Edit", "hold.ts"),
    did(4.9, 38, "Bash", TEST, { kind: "test" }), did(3.6, 20, "Bash", "git diff --stat"), did(2.8, 5, "Edit", "hold.test.ts"), did(2.1, 5, "Edit", "hold.ts"), did(1.6, 13, "Bash", "pnpm typecheck", { kind: "typecheck" }), did(0.23, null, "Bash", TEST, { kind: "test" }),
  ]);
  const resting = row(22, "Say why a coupon does not apply", { state: "at-rest", agentNow: "nobody-seen", agent: "codex", lastWordAt: ago(35), places: [concept("capabilities/coupon-redeem")], sharesWith: ["T-24"] });
  const untaken = row(21, "Show the refund date in the order list", { state: "not-taken", agentNow: "not-known", agent: null, branch: null, writtenAt: ago(200), beganAt: null });
  const gone = row(16, "Sort the reviews by the newest", { state: "gone", agentNow: "nobody-seen", branch: "feat/newest-reviews-first", beganAt: ago(2_000), lastWordAt: ago(1_800) });
  const done = merged(20, "Ask for a reason when an order is cancelled", 130, 3);
  done.places = [concept("capabilities/order-cancel"), concept("capabilities/customer-messaging")];
  const rows = [waiting, working, resting, untaken, done, merged(19, "Keep the cart after signing in", 900, 1), merged(18, "Round points down to whole ones", 1_700, 0), gone];

  const partial = [file("src/orders/partial-cancel.ts", 84, 21), file("src/orders/partial-cancel.test.ts", 60), file("src/orders/cancel-lines.ts", 12, 3)];
  const points = [file("src/points/give-back.ts", 45), file("src/points/ledger.ts", 9, 9)];
  const cancel = [file("src/orders/cancel-reason.ts", 72), file("src/orders/cancel.ts", 18, 6), file("src/orders/cancel.test.ts", 44)];
  const without = { branch: "fix/account-closure-copy", folder: "/shop/.worktrees/closure", task: null, lastCommitAt: ago(80) };
  return {
    list: {
      kind: "read",
      rows: [...rows.map((of) => ({ kind: "ticket" as const, row: of })), { kind: "damaged" as const, number: "T-15" }],
      keeps: {
        groups: [{ about: "Not tried in the shop itself", tickets: 3, lines: [{ ticket: "T-20", line: "L1", text: "Not tried with a real order" }, { ticket: "T-19", line: "L1", text: "Not tried signed out on a phone" }, { ticket: "T-17", line: "L2", text: "Not tried with a real card" }] }],
      },
      withoutTicket: [without],
      older: 12,
      isStillReading: false,
      map: "read",
      stamp: "",
    },
    opened: {
      ...Object.fromEntries(rows.map((of) => [of.number, open(of)])),
      "T-24": open(waiting, {
        asked: "When I cancel one thing from an order, the points I used for it are gone.",
        mustNot: [{ kind: "words", words: "How many points an order earns" }],
        doneWhen: [{ text: "Cancelling one of three lines gives back its share of the points", met: "not-checked", how: null, by: null, checkedAt: null, changedSince: null, earlier: [] }],
        found: [{ foundAt: ago(30), by: null, text: "Points are kept for the order, not for each line." }],
        changes: { kind: "read", total: 6, outside: 1, places: [{ of: { kind: "scope", place: waiting.places[0]! }, files: partial }, { of: { kind: "scope", place: waiting.places[1]! }, files: points }, { of: { kind: "outside", place: owned("capabilities/order-lookup", "Order Lookup") }, files: [file("src/orders/order-row.tsx", 6, 2)] }] },
      }),
      "T-23": open(working, {
        doneWhen: [{ text: "A seat stays taken for ten minutes after checkout opens", met: "met", how: "`hold.test.ts` passes with the clock moved ten minutes", by: null, checkedAt: ago(9), changedSince: 2, earlier: [{ lookedAt: ago(26), how: "`hold.test.ts` passes", by: null }] }, { text: "It is free again when the buyer leaves", met: "not-checked", how: null, by: null, checkedAt: null, changedSince: null, earlier: [] }],
        changes: { kind: "read", total: 4, outside: 0, places: [{ of: { kind: "scope", place: working.places[0]! }, files: [fresh("src/checkout/hold.ts", 96, 0, ago(2)), fresh("src/checkout/hold.test.ts", 58, 0, ago(2.7)), file("src/checkout/checkout.ts", 21, 8)] }, { of: { kind: "scope", place: spec }, files: [fresh(spec.path, 34, 0, ago(41))] }] },
      }),
      "T-19": open(rows.find(({ number }) => number === "T-19")!, { left: [left("L1", "Not tried signed out on a phone", { about: "Not tried in the shop itself", alsoLeftBy: 2 })] }),
      "T-20": open(done, {
        asked: "I want to know why people cancel.",
        mayChange: [done.places[0]!],
        widened: [{ widenedAt: ago(160), by: "codex", places: [done.places[1]!], why: "The mail that confirms the cancellation says the reason too." }],
        mustNot: [{ kind: "place", place: concept("capabilities/payment-cancel"), changed: 0, widenedAt: null }],
        doneWhen: [
          { text: "The reason is asked before the order is cancelled", met: "met", how: "`cancel.test.ts` passes", by: null, checkedAt: ago(134), changedSince: null, earlier: [] },
          { text: "An order can be cancelled without one", met: "met", how: null, by: null, checkedAt: ago(134), changedSince: null, earlier: [] },
          { text: "The support team sees the reason", met: "not-checked", how: null, by: "codex", checkedAt: ago(134), changedSince: null, earlier: [] },
        ],
        did: [{ by: null, text: "The cancel page asks for a reason and keeps it with the order." }],
        decided: [{ by: null, text: "Five reasons and a free line, because the support team sorts by them." }],
        found: [{ foundAt: ago(170), by: "codex", text: "Old orders have no reason and are shown without one." }],
        left: [left("L1", "Not tried with a real order", { about: "Not tried in the shop itself", settledBy: "person", alsoLeftBy: 2 }), left("L2", "The reason is not in the export yet", { heading: "left-out", by: "codex" }), left("L3", "Not read aloud by a screen reader", { settledBy: "person" })],
        commits: { base: "11aa22bb", newest: "33cc44dd", newestAt: ago(140), landed: "55ee66ff", made: [{ commit: "33cc44dd", madeAt: ago(140), subject: "test(orders): cover each reason" }, { commit: "22bb33cc", madeAt: ago(175), subject: "feat(orders): ask why an order is cancelled" }] },
        changes: { kind: "read", total: 4, outside: 0, places: [{ of: { kind: "scope", place: done.places[0]! }, files: cancel }, { of: { kind: "scope", place: done.places[1]! }, files: [file("src/mail/order-cancelled.tsx", 11, 2)] }] },
      }),
      "T-16": open(gone, { commits: { base: "11aa22bb", newest: "77aa88bb99cc", newestAt: ago(1_850), landed: null, made: [{ commit: "77aa88bb99cc", madeAt: ago(1_850), subject: "feat(reviews): sort by the newest" }] }, changes: { kind: "not-read", why: "gone" } }),
      "T-15": { kind: "damaged", path: "/shop/.git/ontology-atlas/tickets/T-15.md", text: "---\nformat: ontology-atlas-ticket/v1\nnumber: 15\nmay_change:\n  - capabilities/che", isCut: false },
    },
    without: { kind: "read", map: "read", work: [{ of: without, places: [{ place: owned("capabilities/account-closure", "Account Closure"), files: [file("src/account/closure.tsx", 40, 12), file("messages/en.json", 4, 4)] }] }] },
    rule: { kind: "read", files: ["AGENTS.md"], havingIt: [], linesThere: null, isNew: false, seen: "seen", text: "## Tickets\n\nBefore changing files, write a ticket with `start_ticket`.\n" },
    ...steps,
    outside: outsideAnswers(nowMs)["no-line"],
    overTime: { rewrites: [{ later: "T-20", earlier: "T-18", lines: 46 }, { later: "T-20", earlier: "T-19", lines: 12 }, { later: "T-23", earlier: "T-19", lines: 31 }, { later: "T-22", earlier: "T-18", lines: 4 }] },
    asks: [{ id: "ask-24", task: "task-24", terminal: "terminal-24", askedAt: ago(4), elsewhere: null, what: { kind: "choice", questions: [{ text: "Give the points back at once, or after the refund?", takesSeveral: false, options: [{ label: "At once", description: "The points can be used again right away." }, { label: "After the refund", description: "They come back together with the money." }] }] } }],
  };
}
