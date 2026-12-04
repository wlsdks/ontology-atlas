import { readFileSync } from "node:fs";
import path from "node:path";

type Claim = Record<string, unknown>;
type Ref = { slug: string; title: string };
type Side = { answer: string; to: string | null; claims: Claim[]; saidBy: Ref[] };
type Place = { slug: string; title: string; says: string; sides: Side[] };

export type MeetingPersonJson = {
  seat: Ref;
  ask: Array<{ slug: string; title: string; text: string }>;
  couldSettle: Array<Place & { why: "said" | "named" | "decides"; throughUnit: Ref | null }>;
  promised: Array<{ slug: string; title: string; due: string | null; state: string | null; pastDue: boolean; throughUnit: Ref | null }>;
  owed: MeetingPersonJson["promised"];
  saidAbout: Array<{ slug: string; title: string; says: string; saidBy: Ref[]; throughUnit: Ref | null }>;
  lastWord: Array<{ slug: string; title: string; says: string; answer: string; to: string | null; claim: Claim; alsoBacks: number }>;
  lastWordMore: number;
};

type MeetingSeatJson = { slug: string; title: string; holder: string | null; unit: Ref | null; lines: number };

/** What the bridge assembles an `organization_meeting_brief` answer for any room from (`organization-bridge.ts`). */
export type MeetingTable = {
  seats: MeetingSeatJson[];
  people: Record<string, MeetingPersonJson>;
  /** A place listed under "They said different things" once every one of `seats` is in the room. */
  between: Array<{ seats: string[]; place: Place }>;
};

/** The crate's golden answer for a room of the claims team lead and the finance lead. */
const GOLDEN = JSON.parse(readFileSync(
  path.resolve(import.meta.dirname, "../../../src-tauri/crates/organization-documents/tests/fixtures/meeting-brief-claims-lead-and-finance-lead.json"),
  "utf8",
)) as { seats: MeetingSeatJson[]; people: MeetingPersonJson[] };

const LEAD = { slug: "organization/roles/claims-team-lead", title: "Claims team lead" };
const FINANCE = { slug: "organization/roles/finance-lead", title: "Finance lead" };

const nobody = (seat: Ref): MeetingPersonJson => ({ seat, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord: [], lastWordMore: 0 });

/**
 * Written by hand: the one thing the golden cannot show. Its two seats never said different
 * standing answers to each other, so its `betweenThem` is empty; this place, with two invented
 * quotes, stands in for one. The bridge takes it out of both seats' "could settle" as the crate
 * would.
 */
const WHO_DECIDES: Place = {
  slug: "organization/decisions/refund-threshold", title: "Refund threshold", says: "decided_by",
  sides: [
    {
      answer: "Claims team lead", to: LEAD.slug, saidBy: [LEAD],
      claims: [{ basis: "said", by: LEAD.slug, when: "2026-11-20", since: null, until: null, ruledOut: null, source: "sources/2026-11-20-shadowing.md", quote: "I sign every refund up to 700 myself.", quoteChecked: true }],
    },
    {
      answer: "Finance lead", to: FINANCE.slug, saidBy: [FINANCE],
      claims: [{ basis: "said", by: FINANCE.slug, when: "2026-11-12", since: null, until: null, ruledOut: null, source: "sources/2026-11-12-finance-meeting.md", quote: "Anything above 500 comes to me.", quoteChecked: true }],
    },
  ],
};

/**
 * The golden's seats and its two people as the crate wrote them; a seat the golden holds no
 * person for (the engineer, the operations manager) answers with nothing on file.
 */
export const MEETING_TABLE: MeetingTable = {
  seats: GOLDEN.seats,
  people: Object.fromEntries(GOLDEN.seats.map((seat) => [
    seat.slug,
    GOLDEN.people.find((person) => person.seat.slug === seat.slug) ?? nobody({ slug: seat.slug, title: seat.title }),
  ])),
  between: [{ seats: [LEAD.slug, FINANCE.slug], place: WHO_DECIDES }],
};
