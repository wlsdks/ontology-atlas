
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
