import type { LineWork, MergedTicket, Part, PartPlace, RowRead, ScopeLine, TicketRow, TicketsOfLineInput, TicketsOfLineOutput, TicketsOutsideScopeOutput, WidenedFor } from "../../../src/shared/contract/tickets";

/** Answers of where work left its scope in the sample shop, one for each state of the tab. */

export const concept = (slug: string): PartPlace => ({ kind: "concept", concept: `capabilities/${slug}` });
export const folder = (path: string): PartPlace => ({ kind: "folder", folder: path });
export type Told = Extract<TicketsOutsideScopeOutput, { kind: "told" }>;

const keyOf = (place: PartPlace) => (place.kind === "concept" ? place.concept : `${place.folder}/`);
const line = (from: PartPlace, to: PartPlace, changed: number, of: number, work: LineWork = { kind: "none" }): ScopeLine => ({ from, to, changed, of, work });

const DAY_MS = 86_400_000;
const daysAgo = (nowMs: number, days: number) => new Date(nowMs - days * DAY_MS).toISOString();

export const LINES: ScopeLine[] = [
  line(concept("checkout"), folder("src/mail"), 7, 8),
  line(folder("src/orders"), folder("src-api/routes/order-status"), 8, 10),
  line(concept("cart"), concept("stock-reservation"), 49, 62),
  line(folder("src/orders"), folder("scripts/exports"), 7, 10),
  line(concept("coupon-redeem"), folder("src/pricing"), 16, 24),
];

const SLUGS = ["points-redemption", "refund", "refund-review", "order-cancel", "order-lookup", "order-placement", "login", "signup", "product-search", "product-detail", "product-review", "flash-sale", "membership-tier", "return-request", "shipment-tracking", "shipping-fee", "restock-alert", "gone-since"];

export const WEAKER: ScopeLine[] = [
  line(folder("src/orders"), folder("src/app/router"), 6, 10),
  line(concept("refund"), folder("src/integrations/payment-providers/settlement-documents"), 20, 34),
  ...SLUGS.slice(3, 13).map((slug, at) => line(concept(slug), at % 2 === 0 ? folder(`src/${slug}/server`) : concept("customer-messaging"), 5 + (at % 3), 12 + at)),
];

/** The parts of the lines and of `more`, the largest first. */
export function partsOf(lines: readonly ScopeLine[], more: Record<string, number> = {}): Part[] {
  const parts = new Map<string, Part>();
  const at = (place: PartPlace) => parts.get(keyOf(place)) ?? parts.set(keyOf(place), { place, tickets: 0, lines: 0, isJudged: true }).get(keyOf(place))!;
  for (const { from, to, of } of lines) {
    at(from).tickets = of;
    at(from).lines += 1;
    at(to).lines += 1;
  }
  for (const [slug, tickets] of Object.entries(more)) at(slug.endsWith("/") ? folder(slug.slice(0, -1)) : concept(slug)).tickets = tickets;
  return [...parts.values()].sort((one, other) => other.tickets - one.tickets);
}

export const told = (nowMs: number, standing: Told["standing"], patch: Partial<Omit<Told, "basis">> & { basis?: Partial<Told["basis"]> } = {}): Told => ({
  kind: "told", standing, calmer: [], parts: [], map: "read", fewestTickets: 8, isKept: true, isMapHistoryKnown: true, ...patch,
  basis: { days: 90, merged: 466, compared: 432, withoutScope: 22, needsMap: 0, notReadable: 12, openTickets: 9, lastMergedAt: daysAgo(nowMs, 0.1), ...patch.basis },
});

const MORE = { "product-registration": 29, "stock-receiving": 14, "faq": 5, "inquiry": 1, "src/mail/": 3 };

const merged = (nowMs: number, number: number, title: string, days: number, meantFor: PartPlace[], wentTo: MergedTicket["wentTo"], placesOutside = wentTo?.filter(({ isOutside }) => isOutside).length ?? 0): MergedTicket => ({ number: `T-${number}`, title, landedAt: daysAgo(nowMs, days), meantFor, wentTo, placesOutside, filesUntold: 0 });
const outside = (place: PartPlace, files = 1) => ({ place, isOutside: true, files });
const inside = (place: PartPlace, files = 1) => ({ place, isOutside: false, files });

const none = { merged: 0, compared: 0, withoutScope: 0, notReadable: 0 };

/** Of `of` tickets begun since T-19 landed, `changed` went that way again; from 8 on another ticket may be written. */
const since = (changed: number, of: number): LineWork => ({ kind: "since", ticket: "T-19", changed, of, untold: 0, barred: of < 8 ? "too-few-since" : changed * 3 < of ? "calmer" : null });

/** The lines with what a person had done about them: one is worked on, one has tickets since, one none yet, one is as often as before, and two are calmer. */
export const settledLines = (nowMs: number, row: TicketRow): Told => {
  const [first, second, third, fourth, fifth] = structuredClone(LINES) as [ScopeLine, ScopeLine, ScopeLine, ScopeLine, ScopeLine];
  const lines = [first, { ...second, work: { kind: "on-it", row } as const }, { ...third, work: since(1, 5) }, { ...fourth, work: since(0, 0) }, { ...fifth, work: since(3, 9) }];
  const calmer = [line(concept("refund"), folder("src/integrations/payment-providers/settlement-documents"), 20, 54, since(1, 20)), line(concept("faq"), concept("customer-messaging"), 6, 19, since(2, 9))];
  return told(nowMs, { kind: "lines", lines, weaker: [], beyond: 0 }, { calmer, parts: partsOf(lines, MORE) });
};

/** Every answer by its name. */
export function outsideAnswers(nowMs: number) {
  const few = told(nowMs, { kind: "few", tickets: [
    merged(nowMs, 20, "Ask for a reason when an order is cancelled", 0.1, [concept("order-cancel"), concept("customer-messaging"), folder("src/orders")], [outside(folder("src-api/routes/order-status"), 3), inside(concept("order-cancel"), 2)]),
    merged(nowMs, 19, "Keep the cart after signing in", 0.7, [concept("cart")], [outside(folder("src/integrations/payment-providers/settlement-documents"), 6), outside(folder("src/integrations/identity/session-store"), 2)], 13),
    merged(nowMs, 18, "Round points down to whole ones, and say beside the total why a tenth of a point is never given back", 1.2, [concept("points-redemption"), concept("points-accrual")], [inside(concept("points-redemption"), 2)]),
    merged(nowMs, 17, "Pay with the card that is kept", 2, [folder("src/integrations/payment-providers/settlement-documents"), folder("src/integrations/identity/session-store"), folder("src/orders")], null),
    merged(nowMs, 16, "Tidy the names in the export", 3, [], [inside(folder("scripts/exports"), 4), inside(folder("src/orders"), 2)], 0),
  ] }, { parts: partsOf([], { "order-cancel": 4, cart: 2, "points-redemption": 1 }), basis: { merged: 5, compared: 3, withoutScope: 1, notReadable: 1 } });
  // A spec changes what it plants, and the lines are the same objects for the next one.
  return structuredClone({
    lines: told(nowMs, { kind: "lines", lines: [...LINES], weaker: [...WEAKER], beyond: 0 }, { parts: partsOf([...LINES, ...WEAKER], MORE) }),
    few,
    "no-line": told(nowMs, { kind: "no-line" }, { parts: partsOf([], { cart: 62, checkout: 8, "coupon-redeem": 24, ...MORE }) }),
    "too-many-without-scope": told(nowMs, { kind: "too-many-without-scope" }, { parts: partsOf([], { cart: 62, checkout: 8, "coupon-redeem": 24, ...MORE }), basis: { merged: 420, compared: 208, withoutScope: 200 } }),
    "none-merged": told(nowMs, { kind: "none-merged" }, { basis: { ...none, lastMergedAt: null } }),
    "none-lately": told(nowMs, { kind: "none-lately" }, { basis: { ...none, lastMergedAt: daysAgo(nowMs, 151) } }),
    reading: { kind: "reading", progress: { read: 1_200, of: 30_000 } } as const,
    "reading-git": { kind: "reading", progress: { read: 30_000, of: 30_000 } } as const,
    unread: { kind: "unread", why: "unreadable" } as const,
    "no-map": told(nowMs, { kind: "lines", lines: [line(folder("src/orders/cancel/server"), folder("src/integrations/payment-providers/settlement"), 8, 11)], weaker: [], beyond: 0 }, {
      parts: partsOf([line(folder("src/orders/cancel/server"), folder("src/integrations/payment-providers/settlement"), 8, 11)], { "src/checkout/": 9, "src/stock/": 7 }), map: "not-asked", isKept: false, basis: { merged: 58, compared: 39, withoutScope: 4, needsMap: 12, notReadable: 3 },
    }),
  } satisfies Record<string, TicketsOutsideScopeOutput>);
}

export type OutsideName = keyof ReturnType<typeof outsideAnswers>;

const REASONS = ["The mail that confirms the order is written in `src/mail/confirm.ts`, and it names the new step.", "주문 확인 메일이 이 폴더에 있다.", "The reader of the mail asks the same store which language was used last.", "A failed payment is told in the same words here, so both had to change at once and in one commit."];

const FIFTY = 50;

/** The tickets behind a line of `outside`, or behind a part where `to` is `null`; they are made up from their number. */
export function answerOfLine(nowMs: number, answer: TicketsOutsideScopeOutput | undefined, { from, to, skip }: TicketsOfLineInput): TicketsOfLineOutput {
  if (answer?.kind !== "told") return { kind: "unread", why: "unreadable" };
  const isSame = (place: PartPlace, asked: { kind: string }) => JSON.stringify(place) === JSON.stringify(asked);
  const { standing, calmer } = answer;
  const found = [...(standing.kind === "lines" ? [...standing.lines, ...standing.weaker] : []), ...calmer].find((each) => isSame(each.from, from) && to && isSame(each.to, to));
  const of = found?.of ?? answer.parts.find(({ place }) => isSame(place, from))?.tickets ?? 0;
  const changed = to ? (found?.changed ?? 0) : of;
  const widened = to && found && changed % 2 === 1 ? Math.min(REASONS.length, changed) : 0;
  const reasons: WidenedFor[] = REASONS.slice(0, widened).map((why, at) => ({ ticket: `T-${742 - 11 * at}`, widenedAt: daysAgo(nowMs, 2 * at), why }));
  const rows = Array.from({ length: Math.max(0, Math.min(FIFTY, changed - skip)) }, (_, at): RowRead => {
    const number = 742 - skip - at;
    const landedAt = daysAgo(nowMs, (skip + at) / 2);
    const row: TicketRow = { number: `T-${number}`, title: `Say step ${number} of the order in the words the buyer knows from the shop`, state: "merged", agentNow: "nobody-seen", report: { kind: "not-given" }, agent: "claude-code", task: null, branch: null, writtenAt: landedAt, beganAt: landedAt, lastWordAt: landedAt, waitingSinceAt: null, landedAt, places: [], outside: null, sharesWith: [] };
    return { kind: "ticket", row };
  });
  return { kind: "read", changed, of, widened, reasons, rows, hasMore: skip + rows.length < changed, map: "read" };
}
