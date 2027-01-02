import { readFileSync } from "node:fs";
import path from "node:path";

import type { OpenedTicket, TicketPlace, TicketRow } from "../../../../src/shared/contract/tickets";
import type { SampleSession } from "../../../../tests/e2e/monitor-sessions-fixture";
import type { PlantedTickets } from "../../../../tests/e2e/tickets/ticket-fakes";
import { CAPTURED_AT } from "../work/app-page";
import type { CaptureLocale } from "../work/words";
import type en from "./core-words.en.json";

/** What the made-up shop holds in the pictures of the download page's five parts. */

export type CoreWords = typeof en;
export const coreWordsOf = (locale: CaptureLocale): CoreWords => JSON.parse(readFileSync(path.join(import.meta.dirname, `core-words.${locale}.json`), "utf8")) as CoreWords;

export const TICKET = "T-31";
const SHIPPING: TicketPlace = { kind: "concept", concept: "capabilities/shipping-fee" };
const PAYMENT: TicketPlace = { kind: "concept", concept: "capabilities/payment-authorize" };
const ago = (minutes: number) => new Date(CAPTURED_AT - minutes * 60_000).toISOString();
const file = (name: string, added: number, removed: number) => ({ path: name, lines: { added, removed }, isCommitted: true, changedAt: null });

/** One ticket of the shop whose agent has ended: two of three points met, and one file changed outside of its plan. */
export function shopTicket({ ticket: words, outside }: CoreWords): PlantedTickets {
  const row: TicketRow = {
    number: TICKET, title: words.title, state: "at-rest", agentNow: "nobody-seen", agent: "claude-code", task: null, branch: "fix/free-shipping",
    report: { kind: "closed", closedAt: ago(1), left: 2 },
    writtenAt: ago(24), beganAt: ago(24), lastWordAt: ago(1), waitingSinceAt: null, landedAt: null, places: [SHIPPING], outside: 1, sharesWith: [],
  };
  const checked = (index: number) => ({ met: "met" as const, how: words.how[index]!, by: null, checkedAt: ago(4), changedSince: null, earlier: [] });
  const open = { met: "not-checked" as const, how: null, by: null, checkedAt: null, changedSince: null, earlier: [] };
  const left = (line: string, text: string, heading: "left-out" | "not-checked", settledBy: "agent" | "person") => ({ line, heading, by: null, about: text, text, settledBy, settled: null, alsoLeftBy: 0 });
  const ticket: OpenedTicket = {
    row, writtenBy: "agent", asked: words.asked, askedIs: "their-words", folder: "/shop", sessionPlace: null, wentOn: [], mayChange: [SHIPPING], widened: [],
    mustNot: [{ kind: "place", place: PAYMENT, changed: 0, widenedAt: null }],
    doneWhen: words.doneWhen.map((text, index) => ({ text, ...(index < words.how.length ? checked(index) : open) })),
    found: [], did: [], decided: [], from: [], settles: null, isLineAwaited: false,
    left: [left("L1", words.left, "left-out", "agent"), left("L2", words.unsure, "not-checked", "person")],
    commits: { base: "11aa22bb", newest: "33cc44dd", newestAt: ago(3), landed: null, made: [] },
    changes: {
      kind: "read", total: 4, outside: 1,
      places: [
        { of: { kind: "scope", place: SHIPPING }, files: [file("src/shipping.mjs", 18, 6), file("src/total.mjs", 9, 4), file("test/shipping.test.mjs", 31, 0)] },
        { of: { kind: "outside", place: { kind: "concept", concept: outside, note: "capabilities/checkout.md" } }, files: [file("src/checkout.mjs", 6, 2)] },
      ],
    },
    map: "read", markdown: "", path: `/shop/.git/ontology-atlas/tickets/${TICKET}.md`,
  };
  return {
    list: { kind: "read", rows: [{ kind: "ticket", row }], keeps: { groups: [] }, withoutTicket: [], older: 0, isStillReading: false, map: "read", stamp: "" },
    opened: { [TICKET]: { kind: "open", ticket } },
    without: { kind: "read", map: "read", work: [] },
    rule: { kind: "read", files: ["AGENTS.md"], havingIt: ["AGENTS.md"], takesBackFrom: [], linesThere: null, isNew: false, seen: "seen", text: "" },
    asks: [], outside: { kind: "told", standing: { kind: "none" } } as never,
    sessions: { status: "read", readSerial: 1, rows: [] }, steps: { serial: 1, whole: true, gone: [], hands: [] },
  };
}

const BRANCHES = ["fix/free-shipping", "feat/find-by-phone", "feat/refund-order-number", "feat/low-stock"] as const;
/** Four agents at work in the shop, the third of which waits for a person. */
export const shopSessions = ({ sessions }: CoreWords): SampleSession[] =>
  sessions.map((name, index): SampleSession => ({
    branch: BRANCHES[index]!, pid: 501 + index, name, commits: [],
    ...(index === 2
      ? { state: "waitingApproval", steps: [{ words: ["node", "scripts/send-mail.mjs", "refund"], startedAgoS: 130, endedAgoS: null }] }
      : { steps: [{ words: ["node", "--test"], kind: "test", startedAgoS: 60, endedAgoS: null }] }),
  }));
