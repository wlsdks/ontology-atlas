import { FIXTURE_OVERVIEW } from "./organization-bridge";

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
  lastWord: Array<{ slug: string; title: string; says: string; answer: string; to: string | null; claim: Claim }>;
  lastWordMore: number;
};

/**
 * What `organization_meeting_brief` answers, per seat, for the folder `FIXTURE_OVERVIEW` describes:
 * the bridge assembles the answer for a room from it (`organization-bridge.ts`). It is written by
 * hand to the command's shape and reuses the overview's claims, except the two quotes of the place
 * the two leads disagree on, which the fixture folder does not hold.
 */
export type MeetingTable = {
  seats: Array<{ slug: string; title: string; holder: string | null; unit: Ref | null; lines: number }>;
  people: Record<string, MeetingPersonJson>;
  /** A place listed under "They said different things" once every one of `seats` is in the room. */
  between: Array<{ seats: string[]; place: Place }>;
};

const LEAD = { slug: "organization/roles/claims-team-lead", title: "Claims team lead" };
const FINANCE = { slug: "organization/roles/finance-lead", title: "Finance lead" };
const ENGINEER = { slug: "organization/roles/engineer", title: "Engineer" };
const OPS = { slug: "organization/roles/ops-manager", title: "Operations manager" };
const CLAIMS_TEAM = { slug: "organization/units/claims-team", title: "Claims team" };
const FINANCE_UNIT = { slug: "organization/units/finance", title: "Finance" };

/** The overview's claims behind one answer of one relation. */
function claimsOf(slug: string, says: string, answer: string): Claim[] {
  const document = FIXTURE_OVERVIEW.documents.find((candidate) => candidate.slug === slug)!;
  const relation = document.relations.find((candidate) => candidate.says === says)!;
  return relation.answers.find((candidate) => candidate.answer === answer)!.claims;
}

const word = (slug: string, title: string, says: string, answer: string, to: string | null) =>
  ({ slug, title, says, answer, to, claim: claimsOf(slug, says, answer)[0] });

const REFUND_THRESHOLD = { slug: "organization/decisions/refund-threshold", title: "Refund threshold", says: "decided_by" };
const WHO_DECIDES: Side[] = [
  {
    answer: "Claims team lead", to: LEAD.slug, saidBy: [LEAD],
    claims: [{ basis: "said", by: LEAD.slug, when: "2026-11-20", since: null, until: null, ruledOut: null, source: "sources/2026-11-20-shadowing.md", quote: "I sign every refund up to 700 myself.", quoteChecked: true }],
  },
  {
    answer: "Finance lead", to: FINANCE.slug, saidBy: [FINANCE],
    claims: [{ basis: "said", by: FINANCE.slug, when: "2026-11-12", since: null, until: null, ruledOut: null, source: "sources/2026-11-12-finance-meeting.md", quote: "Anything above 500 comes to me.", quoteChecked: true }],
  },
];

const nobody = (seat: Ref): MeetingPersonJson => ({ seat, ask: [], couldSettle: [], promised: [], owed: [], saidAbout: [], lastWord: [], lastWordMore: 0 });

export const MEETING_TABLE: MeetingTable = {
  seats: [
    { ...FINANCE, holder: null, unit: FINANCE_UNIT, lines: 4 },
    { ...LEAD, holder: "Rui", unit: CLAIMS_TEAM, lines: 2 },
    { ...ENGINEER, holder: null, unit: CLAIMS_TEAM, lines: 1 },
    { ...OPS, holder: null, unit: null, lines: 0 },
  ],
  people: {
    [LEAD.slug]: {
      ...nobody(LEAD),
      couldSettle: [
        { ...REFUND_THRESHOLD, sides: WHO_DECIDES, why: "said", throughUnit: null },
        {
          slug: "organization/work/refund-approval", title: "Refund approval", says: "takes", why: "decides", throughUnit: null,
          sides: [
            { answer: "2 days", to: null, saidBy: [], claims: claimsOf("organization/work/refund-approval", "takes", "2 days") },
            { answer: "9 days", to: null, saidBy: [], claims: claimsOf("organization/work/refund-approval", "takes", "9 days") },
          ],
        },
      ],
      lastWord: [
        word("organization/decisions/refund-threshold", "Refund threshold", "threshold", "700", null),
        word("organization/roles/claims-team-lead", "Claims team lead", "held_by", "Rui", null),
        word("organization/goals/faster-refunds", "Faster refunds", "wanted_by", "Claims team", CLAIMS_TEAM.slug),
        word("organization/goals/faster-refunds", "Faster refunds", "opposed_by", "Finance", FINANCE_UNIT.slug),
        word("organization/systems/claims-db", "Claims database", "owned_by", "Claims team lead", LEAD.slug),
      ],
      lastWordMore: 2,
    },
    [FINANCE.slug]: {
      ...nobody(FINANCE),
      ask: [{ slug: "organization/systems/ledger", title: "Ledger", text: "Who owns the ledger?" }],
      couldSettle: [
        { ...REFUND_THRESHOLD, sides: WHO_DECIDES, why: "named", throughUnit: null },
        {
          slug: "organization/commitments/ledger-access", title: "Ledger access", says: "due", why: "said", throughUnit: null,
          sides: [
            { answer: "2026-11-15", to: null, saidBy: [FINANCE], claims: claimsOf("organization/commitments/ledger-access", "due", "2026-11-15") },
            { answer: "2026-11-18", to: null, saidBy: [], claims: claimsOf("organization/commitments/ledger-access", "due", "2026-11-18") },
          ],
        },
      ],
      promised: [{ slug: "organization/commitments/ledger-access", title: "Ledger access", due: "2026-11-15", state: "promised", pastDue: true, throughUnit: null }],
      saidAbout: [{ slug: "organization/goals/faster-refunds", title: "Faster refunds", says: "opposed_by", saidBy: [LEAD], throughUnit: FINANCE_UNIT }],
      lastWord: [
        word("organization/commitments/ledger-access", "Ledger access", "promised_by", "Finance lead", FINANCE.slug),
        word("organization/commitments/ledger-access", "Ledger access", "state", "promised", null),
      ],
      lastWordMore: 0,
    },
    [ENGINEER.slug]: {
      ...nobody(ENGINEER),
      owed: [{ slug: "organization/commitments/ledger-access", title: "Ledger access", due: "2026-11-15", state: "promised", pastDue: true, throughUnit: null }],
    },
    [OPS.slug]: nobody(OPS),
  },
  between: [{ seats: [LEAD.slug, FINANCE.slug], place: { ...REFUND_THRESHOLD, sides: WHO_DECIDES } }],
};
