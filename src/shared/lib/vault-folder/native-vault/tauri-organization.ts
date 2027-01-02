import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The organization folder's commands (`src-tauri/crates/vault-screens/src/organization/`). Every value here is what the
 * crate `organization-documents` computes; the screen shows it and computes no rule of its own.
 */

export type OrganizationType = 'unit' | 'role' | 'system' | 'work' | 'decision' | 'commitment' | 'goal';

export type Basis = 'written' | 'said' | 'seen';

/** Why an answer no longer stands. */
export type Retired = 'ruledOut' | 'replaced' | 'ended' | 'history' | 'olderWord';

export interface OverviewClaim {
  basis: Basis;
  /** The speaker's role, for `said`. */
  by: string | null;
  when: string;
  since: string | null;
  until: string | null;
  ruledOut: string | null;
  source: string;
  quote: string;
  /** `false` for a source the quote check cannot read (a PDF, a scan). */
  quoteChecked: boolean;
}

export interface OverviewAnswer {
  /** The target's title for a link, the literal otherwise. */
  answer: string;
  /** The target's slug for a link. */
  to: string | null;
  standing: boolean;
  retired: Retired | null;
  claims: OverviewClaim[];
  /** What identifies each claim that is not ruled out: what somebody who says it is not so was shown. */
  claimIds: string[];
  /** Of an answer ruled out, the ruling `nativeOrganizationRestore` takes back. */
  ruling?: OrganizationRuling;
}

export interface OverviewRelation {
  says: string;
  /** The organization has one answer at a time to it. */
  one: boolean;
  /** Standing answers first. */
  answers: OverviewAnswer[];
}

export interface OpenQuestion {
  text: string;
  /** The role the document names to ask, when it names one. */
  ask: string | null;
}

export interface OverviewDocument {
  slug: string;
  type: OrganizationType;
  title: string;
  summary: string;
  relations: OverviewRelation[];
  openQuestions: OpenQuestion[];
  /** The person wrote under `## My reading`; its text never reaches the screen. */
  hasReading: boolean;
}

export interface AccountsDiffer {
  slug: string;
  says: string;
  /** The bases on the two sides of each pair of differing answers, `written-said` and so on. */
  between: string[];
}

export interface PaperOutOfDate {
  slug: string;
  says: string;
  /** A link's target slug, or the literal. */
  paper: string;
  now: string[];
  why: Retired;
}

export interface Secondhand {
  /** The goal. */
  slug: string;
  says: 'wanted_by' | 'opposed_by' | string;
  /** The unit or role the stance is about. */
  about: string;
  saidBy: string[];
}

export interface NotKnown {
  slug: string;
  missing: string;
  /** The answers that stopped standing because what they named ended. */
  lastAnswerEnded: string[];
}

export interface PastDue {
  slug: string;
  due: string;
  state: string | null;
}

export interface OrganizationProblem {
  /** A slug, or `<slug> claim <n>`. */
  where: string;
  code: string;
  detail: string;
}

export interface OrganizationOverview {
  documents: OverviewDocument[];
  accountsDiffer: AccountsDiffer[];
  paperOutOfDate: PaperOutOfDate[];
  secondhand: Secondhand[];
  notKnown: NotKnown[];
  pastDue: PastDue[];
  /**
   * The folder by its work, the most pressing first: each work that is part of no other, with what
   * belongs to it (itself, its steps, then the rest). `alsoIn` names the other works a document is
   * linked with, by slug.
   */
  workBands: { work: string; holds: { slug: string; alsoIn: string[] }[]; jobs: { path: string; title: string }[] }[];
  /** The documents with a finding that belong to no work, ordered the same way. */
  unattached: string[];
  /** Source files no claim cites and the read log does not name, in name order. */
  sourcesUnread: string[];
  problems: OrganizationProblem[];
  documentsRead: number;
  documentsUnreadable: number;
}

/** The overview of the organization folder at `rootPath` on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationOverview(rootPath: string, today: string): Promise<OrganizationOverview | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationOverview>('organization_overview', { rootPath, today });
}

/** A document named by the brief: its slug and its title. */
export interface MeetingRef {
  slug: string;
  title: string;
}

/** A role document with no standing `ended`: someone who can be in the room. */
export interface MeetingSeat {
  slug: string;
  title: string;
  /** The standing `held_by`, when there is exactly one. */
  holder: string | null;
  /** The standing `in`. */
  unit: MeetingRef | null;
  /** How many lines sections 2 to 5 of the brief would hold for this seat alone. */
  lines: number;
}

/** One standing answer of a place where accounts differ, and the seats of the room that said it. */
export interface MeetingSide {
  answer: string;
  to: string | null;
  claims: OverviewClaim[];
  saidBy: MeetingRef[];
}

/** A place where accounts differ between two seats of the room. */
export interface MeetingPlace {
  slug: string;
  title: string;
  says: string;
  sides: MeetingSide[];
}

export interface MeetingAsk {
  slug: string;
  title: string;
  text: string;
}

/** Why a seat could settle a place: it said one side, it is one of the answers, or it decides the document. */
export type MeetingSettleWhy = 'said' | 'named' | 'decides';

export interface MeetingSettle {
  slug: string;
  title: string;
  says: string;
  sides: MeetingSide[];
  why: MeetingSettleWhy;
  /** The seat's unit, when the line names the unit and not the seat. */
  throughUnit: MeetingRef | null;
}

/** A commitment the seat promised, or one promised to it. */
export interface MeetingPromise {
  slug: string;
  title: string;
  due: string | null;
  state: string | null;
  pastDue: boolean;
  throughUnit: MeetingRef | null;
}

/** A stance others said about the seat or its unit. */
export interface MeetingSaidAbout {
  slug: string;
  title: string;
  says: string;
  saidBy: MeetingRef[];
  throughUnit: MeetingRef | null;
}

/** One utterance of the seat: the first standing claim it said in those words, on that day. */
export interface MeetingWord {
  slug: string;
  title: string;
  says: string;
  answer: string;
  to: string | null;
  claim: OverviewClaim;
  /** How many other standing claims by the seat rest on the same utterance (source, quote, day). */
  alsoBacks: number;
}

/** The brief for one seat of the room. */
export interface MeetingPerson {
  seat: MeetingRef;
  ask: MeetingAsk[];
  couldSettle: MeetingSettle[];
  promised: MeetingPromise[];
  owed: MeetingPromise[];
  saidAbout: MeetingSaidAbout[];
  /** Newest first. */
  lastWord: MeetingWord[];
}

export interface MeetingBrief {
  /** Most lines first. */
  seats: MeetingSeat[];
  /** The slugs asked for that are seats, in the order given. */
  room: string[];
  /** Empty unless the room holds two or more seats. */
  betweenThem: MeetingPlace[];
  /** One per seat of the room, in its order. */
  people: MeetingPerson[];
}

/** The brief for the seats of `room` (slugs) on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationMeetingBrief(rootPath: string, room: readonly string[], today: string): Promise<MeetingBrief | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<MeetingBrief>('organization_meeting_brief', { rootPath, room, today });
}

/** How a seat or a unit holds a document. */
export type ChartHold = 'decides' | 'owns' | 'opensAccess' | 'does';

/** A decision, system or work held by a seat or a unit, or by no one. */
export interface ChartHolding {
  slug: string;
  title: string;
  /** The title's part after ` — `, the title when it has none. */
  short: string;
  type: 'decision' | 'system' | 'work';
  hold: ChartHold;
  /** The relation takes one answer and more than one stands. */
  differs: boolean;
  /** The other standing holders of the same relation. */
  others: MeetingRef[];
  /** Holders a written claim names whose answer no longer stands. */
  paperOnly: MeetingRef[];
}

/** A room: a unit document. */
export interface ChartUnit {
  slug: string;
  title: string;
  /** The room this room is drawn in; `null` for a top-level room and the unit that would close a loop. */
  partOf: string | null;
  /** More than one `part_of` stands. */
  partOfDiffers: boolean;
  /** The standing `ended`: a date or `unknown`. */
  ended: string | null;
  holds: ChartHolding[];
  /** The seats whose unit is this one, not those of rooms inside it. */
  seats: number;
  /** Holdings whose accounts differ, on the unit and its seats. */
  differ: number;
  /** Past-due promises the unit or its seats made. */
  pastDue: number;
}

/** An open commitment a seat made. */
export interface ChartPromise {
  slug: string;
  title: string;
  to: MeetingRef | null;
  due: string | null;
  pastDue: boolean;
  daysLate: number;
}

/** A seat: a role document. */
export interface ChartSeat {
  slug: string;
  title: string;
  /** The standing `in` when exactly one stands. */
  unit: string | null;
  /** The standing `held_by` when exactly one stands. */
  holder: string | null;
  ended: string | null;
  holds: ChartHolding[];
  /** Open questions whose `ask` names the seat. */
  ask: number;
  differ: number;
  pastDue: { count: number; daysLate: number } | null;
  promises: ChartPromise[];
}

export interface ChartStance {
  who: MeetingRef;
  /** Only others said it of that unit or seat. */
  secondhandOnly: boolean;
}

export interface ChartGoal {
  slug: string;
  title: string;
  wantedBy: ChartStance[];
  opposedBy: ChartStance[];
  pullsAgainst: MeetingRef[];
  differs: boolean;
  /** Someone opposes it, it pulls against another goal or is pulled against, or its accounts differ. */
  tension: boolean;
}

export interface OrganizationChart {
  /** Every unit, in the folder's order. */
  units: ChartUnit[];
  /** Every role, in the folder's order. */
  seats: ChartSeat[];
  /** Goals with tension first, each next to the goals it pulls against, then by title. */
  goals: ChartGoal[];
  /** Decisions with no standing decider, systems with no standing owner, work nobody does. */
  heldByNoOne: ChartHolding[];
}

/** The org chart of the folder at `rootPath` on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationChart(rootPath: string, today: string): Promise<OrganizationChart | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationChart>('organization_chart', { rootPath, today });
}

/** What a report rests on: every claim of the folder that is not ruled out. */
export interface ReportBasis {
  /** The distinct source files those claims cite. */
  sources: number;
  claims: number;
  /** The earliest and latest `when`, `null` when there is no claim. */
  from: string | null;
  to: string | null;
}

/** A written claim: the customer's own document, quoted. */
export interface ReportWritten {
  when: string;
  /** `null` when a spoken or seen claim cites the same file: its name is withheld, and nothing marks the absence. */
  source: string | null;
  quote: string;
  quoteChecked: boolean;
}

/** The `said` or `seen` claims of an answer: how many, and the latest day. Never who, never what. */
export interface ReportHeard {
  count: number;
  latest: string;
}

/** One answer of a finding and the evidence behind it. */
export interface ReportSide {
  /** The target's title for a link, the literal otherwise; `null` when the answer is a speaker's own words, withheld. */
  answer: string | null;
  /** The target's slug for a link. */
  to: string | null;
  /** Why the answer no longer stands. */
  retired: Retired | null;
  /** The newest written claims, newest first. */
  written: ReportWritten[];
  /** The written claims not shown. */
  writtenMore: number;
  said: ReportHeard | null;
  seen: ReportHeard | null;
}

/** A document and one of its relations. */
export interface ReportFinding {
  slug: string;
  title: string;
  type: OrganizationType;
  says: string;
  /** Standing first. Empty in "more than one answer". */
  paper: ReportSide[];
  /** Standing first, never empty; in "more than one answer", every answer. */
  practice: ReportSide[];
}

/** A decision, system or work nobody holds. */
export interface ReportHolding {
  slug: string;
  title: string;
  type: 'decision' | 'system' | 'work';
  hold: ChartHold;
}

/**
 * Two goals that pull against each other, `goal` the one whose title sorts first. A unit or seat is
 * named only when a document says it wants the goal; those who only said so are a count.
 */
export interface ReportPull {
  goal: MeetingRef;
  against: MeetingRef;
  wantedBy: MeetingRef[];
  wantedBySpokenOnly: number;
  againstWantedBy: MeetingRef[];
  againstWantedBySpokenOnly: number;
}

/** A relation a document should answer and nobody has. */
export interface ReportMissing {
  slug: string;
  title: string;
  type: OrganizationType;
  says: string;
}

/** A promise past its date. */
export interface ReportLate {
  slug: string;
  title: string;
  /** The standing `promised_by` when exactly one stands. */
  promisedBy: MeetingRef | null;
  due: string;
  daysLate: number;
}

/** How much of the folder the report leaves out, by kind. */
export interface ReportLeftOut {
  /** The `said` and `seen` claims counted and dated without their words. */
  spoken: number;
  /** Stances known only secondhand. */
  secondhand: number;
  openQuestions: number;
  /** Documents with the person's own reading. */
  readings: number;
  /** Measures with no value yet: nothing to report of them. */
  measuresWithoutValue: number;
}

/** A measure's value and its day in the report: never who read it nor its words. */
export interface ReportValue {
  value: number;
  when: string;
  /** How it is known: two values of different bases are two accounts, not a change. */
  basis: Basis;
}

/**
 * One goal's measure as the customer reads it: from its baseline to its latest value, against the
 * target, with the verdict and how far off it is or why it cannot say. The claims behind it are
 * cited as a finding's: written ones quoted, spoken or seen ones counted and dated.
 */
export interface ReportMeasureLine {
  goal: MeetingRef;
  /** `null` when the name repeats a spoken or seen quote, withheld. */
  name: string | null;
  unit: string | null;
  baseline: ReportValue;
  /** `null` when the baseline is the only value. */
  latest: ReportValue | null;
  target: { bound: 'at_most' | 'at_least'; value: number; judged: string | null } | null;
  verdict: MeasureVerdictKind;
  /** The value the verdict speaks of: the judged one for met, not met and cannot say, else the latest. */
  verdictValue: ReportValue;
  /** How far that value is outside the target, when it is. */
  gap: number | null;
  /** For cannot say, the first caution that keeps it from met; a baseline caution names no role. */
  reason: MeasureCaution | null;
  written: ReportWritten[];
  writtenMore: number;
  said: ReportHeard | null;
  seen: ReportHeard | null;
}

/**
 * The folder's findings for the customer, in the report's order. No field can hold a speaker, a
 * spoken quote or a spoken claim's file.
 */
export interface OrganizationReport {
  basis: ReportBasis;
  /** Each goal's measures that have a value, goals in the folder's order. */
  measures: ReportMeasureLine[];
  paperAndPractice: ReportFinding[];
  moreThanOneAnswer: ReportFinding[];
  heldByNoOne: ReportHolding[];
  goalsPull: ReportPull[];
  notKnown: ReportMissing[];
  pastDue: ReportLate[];
  leftOut: ReportLeftOut;
}

/** The report of the folder at `rootPath` on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationReport(rootPath: string, today: string): Promise<OrganizationReport | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationReport>('organization_report', { rootPath, today });
}

/** A deliverable's kind: who reads it and the sections it holds. */
export type DeliverableKind = 'scope' | 'field-note' | 'weekly';

/** What a line of a deliverable rests on, weakest first. */
export type DeliverableMark = 'unsupported' | 'gone' | 'unknown' | 'unsettled' | 'said' | 'seen' | 'paper';

/** How many lines carry each mark. */
export type DeliverableCounts = Record<DeliverableMark, number>;

/** A deliverable in the list: its counts, and the code of what breaks its shape, if anything. */
export interface DeliverableListed {
  path: string;
  /** Written `type:` in the file, as an organization document's is. */
  type: DeliverableKind | null;
  title: string | null;
  written: string | null;
  counts: DeliverableCounts;
  /** Lines with a number not in the folder or a speaker's words. */
  flagged: number;
  problem: string | null;
}

/** One standing answer of a cited place: never a quote or a speaker. */
export interface DeliverableAnswer {
  answer: string;
  to: string | null;
  written: number;
  said: number;
  seen: number;
  latest: string;
}

/** A place a line cites, as the folder answers it now. */
export interface DeliverableCite {
  /** As the line wrote it, `<slug>#<says>`. */
  place: string;
  slug: string;
  title: string;
  type: OrganizationType | null;
  says: string;
  state: DeliverableMark;
  answers: DeliverableAnswer[];
}

export interface DeliverableLine {
  /** The line without its citations. */
  text: string;
  /** `null`: a proposing line that cites nothing. */
  mark: DeliverableMark | null;
  cites: DeliverableCite[];
  numbersNotFound: string[];
  carriesSpeakerWords: boolean;
}

export interface DeliverableSection {
  heading: string;
  /** The section states; otherwise it proposes. */
  states: boolean;
  lines: DeliverableLine[];
  /** In a document for the customer: the heading holds a speaker's words, as a line would. */
  carriesSpeakerWords: boolean;
}

export type DeliverableProblemCode =
  | 'unreadable' | 'unreadableProperties' | 'unknownKeys' | 'missingTitle'
  | 'badDate' | 'badType' | 'textBeforeSections' | 'sectionCount';

/** One deliverable, each line judged against the folder. `text` is the raw file, set only with `problem`. */
export interface Deliverable {
  path: string;
  /** Written `type:` in the file, as an organization document's is. */
  type: DeliverableKind | null;
  title: string | null;
  /** In a document for the customer: the title holds a speaker's words, as a line would. */
  titleCarriesSpeakerWords: boolean;
  written: string | null;
  forCustomer: boolean;
  sections: DeliverableSection[];
  counts: DeliverableCounts;
  flagged: number;
  /** The file has a `## Mine`. */
  mine: boolean;
  /** `values` are what the reason's words name; `detail` is the English line an agent's request carries. */
  problem: { code: DeliverableProblemCode; values: string[]; detail: string } | null;
  text: string | null;
}

/** The deliverables of the folder at `rootPath` on `today`, newest first; `null` outside the installed app. */
export async function nativeOrganizationDeliverables(rootPath: string, today: string): Promise<DeliverablesAnswer | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<DeliverablesAnswer>('organization_deliverables', { rootPath, today });
}

/** One read of the folder's deliverables: the list, and each one judged whole from the same read, in its order. */
export interface DeliverablesAnswer {
  items: DeliverableListed[];
  documents: Deliverable[];
}

/** A document on the organization map, at the position the layout gave it. */
export interface OrganizationMapDocument {
  slug: string;
  type: OrganizationType;
  title: string;
  /** Laid out by unit (`map-layout`'s `unit_layout`), in the map's world units: CSS pixels at zoom 1. */
  x: number;
  y: number;
  /** The unit it gathers around: a unit itself, a role's unit, or the unit of whoever owns, does, decides, promised or wants it. */
  home: string | null;
  /** The relations the folder expects of it with no standing answer, each drawn as a stub. */
  notKnown: string[];
  pastDue: boolean;
  /** How many lines meet it. */
  degree: number;
  /** Where the layout kept room for its title: beside the mark, facing away from its hub, or under it. */
  titleSide: 'right' | 'left' | 'below';
  /** The top-level unit whose family it stands in, by `part_of` above its home; `null` without a home. */
  family: string | null;
  /** A unit's parent and what its hub captions; absent on every other document. */
  unit?: OrganizationMapUnit;
}

/**
 * What a unit's hub captions. Its subtree is every document whose home is the unit or a unit below
 * it, other than the unit itself; a child unit counts as a unit.
 */
export interface OrganizationMapUnit {
  /** The unit its first standing `part_of` names, when that is a unit of the folder. */
  parent: string | null;
  subtree: Record<OrganizationType, number>;
  /** Documents of the subtree with a line leaving them whose accounts differ. */
  differs: number;
  /** Documents of the subtree with an expected relation nobody answered. */
  notKnown: number;
  pastDue: number;
}

/** A standing answer that names another document, drawn as a line. */
export interface OrganizationMapLink {
  from: string;
  says: string;
  to: string;
  /** The bases of its claims not ruled out, in the order seen, written, said; the first sets the line's style. */
  bases: Basis[];
  /** Accounts of this relation on `from` differ. */
  differs: boolean;
}

export interface OrganizationMap {
  documents: OrganizationMapDocument[];
  links: OrganizationMapLink[];
  extent: { minX: number; minY: number; maxX: number; maxY: number };
  /** The units as one sheet where the whole map could not name them all; otherwise `null`. */
  sheet: OrganizationUnitSheet | null;
}

/** The sheet's order and packing (`map-layout`'s `unit_sheet`), in columns and lines. */
export interface OrganizationUnitSheet {
  /** The units over every division, the top one first. */
  above: string[];
  divisions: { id: string; departments: { id: string | null; span: number; teams: { id: string; depth: number }[] }[] }[];
  /** One for each number of columns the sheet may have. */
  /** Units that are part of none and hold none. */
  loose: string[];
  packings: { columns: number; divisionLines: { departments: number; lines: number }[][]; rows: number[][][] }[];
}

/** A position the map shows a document at, which the next layout keeps. */
export interface OrganizationMapHeldPosition {
  slug: string;
  x: number;
  y: number;
}

/**
 * The organization map of the folder at `rootPath` on `today` (`YYYY-MM-DD`), keeping every `held`
 * position whose slug is still a document; `null` outside the installed app.
 */
export async function nativeOrganizationMap(
  rootPath: string,
  today: string,
  held: readonly OrganizationMapHeldPosition[],
): Promise<OrganizationMap | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationMap>('organization_map', { rootPath, today, held });
}

/** One hop of a way, in the way's order; `forward` when the link itself points from `from` to `to`. */
export interface OrganizationWayHop {
  from: string;
  to: string;
  says: string;
  forward: boolean;
  /** The link's strongest basis; `null` when none is left. */
  basis: Basis | null;
  differs: boolean;
}

export interface OrganizationWay {
  hops: OrganizationWayHop[];
  /** The weakest basis among the hops; `null` when a hop has none. */
  weakest: Basis | null;
}

/**
 * Every shortest way between two documents, at most eight and six hops, best first. `none` says why
 * there is no way: `beyond` when the two are joined by more than six hops; otherwise `nearest`
 * names the document nearest each end, when there is a pair to name.
 */
export interface OrganizationWays {
  ways: OrganizationWay[];
  more: boolean;
  none: { beyond: boolean; nearest: [string, string] | null } | null;
}

/**
 * Every shortest way from `from` to `to` in the folder at `rootPath` on `today`; `null` outside the installed app.
 * `apartFromChart`: one that does not run along the organization chart comes first, even when it is longer.
 */
export async function nativeOrganizationMapWays(rootPath: string, today: string, from: string, to: string, apartFromChart: boolean): Promise<OrganizationWays | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationWays>('organization_map_ways', { rootPath, today, from, to, apartFromChart });
}

/** A document Find lists: `score` 7 for the whole title down to 3 for Hangul typed in progress. */
export interface OrganizationFoundDocument {
  slug: string;
  score: number;
}

/**
 * The map's documents whose title matches `query` by the app's name matcher, best first, at most
 * eight; `null` outside the installed app.
 */
export async function nativeOrganizationMapFind(
  query: string,
  documents: ReadonlyArray<{ slug: string; title: string }>,
): Promise<OrganizationFoundDocument[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationFoundDocument[]>('organization_map_find', { query, documents: documents.map(({ slug, title }) => ({ slug, title })) });
}

/** How a measure's reading or target is known: the claim's basis. */
export type MeasureBasis = Basis;

/** One value of a measure on one day (`when`), with the claim it is. */
export interface MeasureReading {
  value: number;
  when: string;
  basis: MeasureBasis;
  /** The speaker's role slug, for `said`. */
  by: string | null;
  byTitle: string | null;
  /** The number of cases it rests on. */
  sample: number | null;
  source: string;
  quote: string;
  /** The earliest reading. */
  baseline: boolean;
}

/** The value a measure must reach: at most or at least `value`, judged on `judged` when it names a day. */
export interface MeasureTarget {
  bound: 'at_most' | 'at_least';
  value: number;
  judged: string | null;
  basis: MeasureBasis;
  by: string | null;
  byTitle: string | null;
  when: string;
  source: string;
  quote: string;
}

export type MeasureVerdictKind = 'no-readings' | 'no-target' | 'not-yet' | 'not-read-since' | 'met' | 'not-met' | 'cannot-say';

/** What makes a comparison less than trustworthy, in the order the screen lists them. */
export type MeasureCaution =
  | { kind: 'not-defined' }
  | { kind: 'definitions-differ' }
  | { kind: 'targets-differ' }
  | { kind: 'one-reading' }
  | { kind: 'definition-changed'; date: string }
  | { kind: 'baseline-said'; role: string | null; latestBasis: 'seen' | 'written' }
  | { kind: 'readings-differ'; date: string }
  | { kind: 'small-sample'; sample: number }
  | { kind: 'no-balance'; goal: string };

/** A goal's number: what is counted, its readings by day, its target, and what the crate judges of them. */
export interface OrganizationMeasure {
  name: string;
  /** What is counted, from the standing `measure` claim. */
  counted: string | null;
  unit: string | null;
  target: MeasureTarget | null;
  /** Sorted by day. */
  readings: MeasureReading[];
  /** Days on which what is counted changed. */
  definitionChanges: string[];
  /** `reading` indexes `readings`: the latest, or the judged one; absent for `no-readings`. */
  /** `gap`: how far the reading the verdict speaks of is outside the target; absent at or inside it. */
  verdict: { kind: MeasureVerdictKind; reading?: number; gap?: number };
  cautions: MeasureCaution[];
}

/** The folder's measures by goal, in Organization's order, and the goals that have none. */
export interface OrganizationMeasures {
  goals: Array<{ slug: string; title: string; measures: OrganizationMeasure[] }>;
  goalsWithout: Array<{ slug: string; title: string }>;
}

/** The measures of the folder at `rootPath` on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationMeasures(rootPath: string, today: string): Promise<OrganizationMeasures | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationMeasures>('organization_measures', { rootPath, today });
}

/** A standing answer that names a document, with the bases of the claims behind it. */
export interface FlowLink {
  slug: string;
  title: string;
  bases: Basis[];
}

/** A standing literal answer, with the bases of the claims behind it. */
export interface FlowValue {
  value: string;
  bases: Basis[];
}

/** One step of a process, as `organization_flow` places it. */
export interface FlowStep {
  slug: string;
  title: string;
  /** The longest way from a first step, returns left out; a first step is 0. A step whose order is not stated stands one layer after the last ordered one. */
  layer: number;
  /** Its place among the steps whose order is stated, from 1; `null` when no `then` enters or leaves it. */
  number: number | null;
  doers: FlowLink[];
  /**
   * The row the step is drawn in: its first doer's slug, or with none of its own the process's
   * doer when the process has exactly one (a placement default, not a claim; `noDoer` stays
   * true); `null` in the "not known" row.
   */
  row: string | null;
  systems: FlowLink[];
  takes: FlowValue[];
  /** The accounts give different values for how long it takes. */
  takesDiffer: boolean;
  /** What the step rests on: its `part_of`, its arrows and its doers. */
  bases: Basis[];
  /** Only written claims, and a seen arrow goes around it. */
  onlyWritten: boolean;
  /** No standing `done_by` of its own, whatever row it is drawn in. */
  noDoer: boolean;
}

/** A `then` between two steps, every claim of it gathered. */
export interface FlowArrow {
  from: string;
  to: string;
  bases: Basis[];
  conditions: Array<{ basis: Basis; if: string }>;
  onlyWritten: boolean;
  /** No written claim, in a process that has written arrows. */
  onlySeenOrSaid: boolean;
  /** It goes back to a step on the way to its start. */
  returns: boolean;
  /** The steps of the written way it goes around, in order. */
  skips: string[];
}

/** A decision a step needs, with its thresholds and who decides. */
export interface FlowGate {
  step: string;
  slug: string;
  title: string;
  thresholds: FlowValue[];
  thresholdsDiffer: boolean;
  decidedBy: FlowLink[];
  decidedByDiffers: boolean;
}

/** One process: its steps in order, the rows they sit in, the arrows, gates and what hangs on it. */
export interface ProcessFlow {
  slug: string;
  title: string;
  steps: FlowStep[];
  /** The doers in the order a case first reaches them; `null` is the "not known" row. */
  rows: Array<{ slug: string; title: string } | null>;
  arrows: FlowArrow[];
  gates: FlowGate[];
  /** Open commitments about the process, a step, or a system a step uses: past due first. */
  commitments: Array<{ slug: string; title: string; about: string; due: string | null; state: string | null; pastDue: boolean }>;
  /** The goals that change the process or a step, each measure with its latest value, target and verdict. */
  goals: Array<{
    slug: string;
    title: string;
    changes: string[];
    measures: Array<{ name: string; unit: string | null; latest: number | null; latestWhen: string | null; target: { bound: 'at_most' | 'at_least'; value: number } | null; verdict: MeasureVerdictKind }>;
  }>;
  /** The folder's own number of steps per basis, and each `steps` answer that differs from it with the bases it differs in. */
  count: {
    byBasis: Array<{ basis: Basis; steps: number }>;
    /** Its steps, the process itself left out. */
    steps: number;
    /** The steps some `then` enters or leaves: those with a `number`. */
    ordered: number;
    differingClaims: FlowValue[];
  };
}

/** Every process of the folder, the most steps first, and the work that has no steps yet. */
export interface OrganizationFlow {
  processes: ProcessFlow[];
  withoutSteps: Array<{ slug: string; title: string }>;
}

/** The flow of every process of the folder at `rootPath` on `today` (`YYYY-MM-DD`); `null` outside the installed app. */
export async function nativeOrganizationFlow(rootPath: string, today: string): Promise<OrganizationFlow | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationFlow>('organization_flow', { rootPath, today });
}

/** A document an answer names: its slug and its title. */
export interface OrganizationDocumentRef {
  slug: string;
  title: string;
}

/** How sure an answer is: one of four steps, never a number. */
export type CertaintyStep = 'firm' | 'stated' | 'thin' | 'differ';

/** One independent account behind an answer: seeing is one voice, a speaker one, a written file one. */
export interface CertaintyVoice {
  basis: Basis;
  /** The speaker's role slug, for `said`. */
  by: string | null;
  /** The source file, for `written`. */
  source: string | null;
  /** The newest day among this voice's standing claims behind the answer. */
  newest: string;
  /** A said voice on its own seat or unit, on what either does, owns, decides or promised, or on its own stance. */
  ownGround: boolean;
}

/** One standing answer, its step and the reasons for it. */
export interface AnswerCertainty {
  slug: string;
  says: string;
  /** The target's title for a link, the literal otherwise. */
  answer: string;
  to: string | null;
  step: CertaintyStep;
  /** Seen, then written by file, then said by speaker. */
  voices: CertaintyVoice[];
  newest: string;
  /** Days from `newest` to today; below zero for a claim dated after today. */
  daysOld: number;
  /** `daysOld` is at most `windowDays`. */
  fresh: boolean;
  /** For `differ`, every standing answer of the place, this one among them; empty otherwise. */
  differing: Array<{ answer: string; to: string | null; voices: CertaintyVoice[] }>;
}

/** How sure every standing answer of a folder is, in Organization's order of documents and relations. */
export interface OrganizationCertainty {
  today: string;
  windowDays: number;
  answers: AnswerCertainty[];
}

/** How sure every standing answer of the folder at `rootPath` is on `today`; `null` outside the installed app. */
export async function nativeOrganizationCertainty(rootPath: string, today: string): Promise<OrganizationCertainty | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationCertainty>('organization_certainty', { rootPath, today });
}

/** What might break, in the order Today lists the kinds. */
export type RiskKind = 'blocked' | 'differingOnPath' | 'opposed' | 'oneSeat' | 'thinLoadBearing';

/** An answer a risk rests on, with its step; `answer` and `step` are `null` where nothing stands. */
export interface RiskReason {
  slug: string;
  says: string;
  answer: string | null;
  to: string | null;
  step: CertaintyStep | null;
}

/** One thing that might break: what it is about (the first is the subject), why, and the seats to ask. */
export interface OrganizationRisk {
  kind: RiskKind;
  about: OrganizationDocumentRef[];
  reasons: RiskReason[];
  /** Empty when no next move is computed. Never the person's own seat. */
  ask: OrganizationDocumentRef[];
  /** The person's own seat was one to ask and is left out of `ask`: the next move is theirs. */
  mine: boolean;
  /** How many other documents link to the first of `about`. */
  linkedFrom: number;
  daysLate: number | null;
  daysUntil: number | null;
}

/** An open promise, and whose it is once the person's seat is known. */
export interface TodayPromise {
  commitment: OrganizationDocumentRef;
  from: OrganizationDocumentRef[];
  to: OrganizationDocumentRef[];
  due: string | null;
  state: string | null;
  daysLate: number | null;
  /** Zero for today. */
  daysUntil: number | null;
  mine: 'give' | 'receive' | null;
}

/** Today's answer for one folder: every list in a fixed order the crate states. */
export interface OrganizationToday {
  today: string;
  seat: OrganizationDocumentRef | null;
  risks: OrganizationRisk[];
  /** Past due first, then by due day, those with no day last. */
  promises: TodayPromise[];
  /**
   * What arrived on or after `since` (the first open: the folder's first read day). `answers` holds
   * at most six, differing first, then thin answers a risk rests on, then the latest, grouped by
   * document; `total` counts every one.
   */
  new: {
    since: string | null;
    fromFirstRead: boolean;
    answers: Array<{ document: OrganizationDocumentRef; says: string; answer: string; to: string | null; step: CertaintyStep; arrived: string }>;
    total: number;
    /** Every standing answer of the folder arrived in the window, as after a first read: none of them is news. */
    everyAnswerNew: boolean;
  };
  /** At most four questions, those on a risk first; `total` counts every open question. */
  toAsk: {
    /** `mine` when `ask` is the person's own seat. */
    questions: Array<{ document: OrganizationDocumentRef; text: string; ask: OrganizationDocumentRef | null; mine: boolean; onRisk: boolean }>;
    total: number;
    /** `mine` on the person's own seat. */
    bySeat: Array<{ seat: OrganizationDocumentRef; count: number; mine: boolean }>;
  };
  /** Deliverables with no `## Mine`, newest first. */
  draftsWaiting: Array<{ path: string; type: DeliverableKind | null; title: string | null; written: string | null }>;
  sourcesUnread: string[];
  /** Set only on a day with nothing new and nothing past due: the promises of the next five days. */
  calm: { nextDays: TodayPromise[] } | null;
}

/**
 * Today for the folder at `rootPath` on `today`, for a person who last looked on `since` (`null` on
 * the first open) and sits in the role `seat` (`null` when not said); `null` outside the installed app.
 */
export async function nativeOrganizationToday(
  rootPath: string,
  today: string,
  since: string | null,
  seat: string | null,
): Promise<OrganizationToday | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationToday>('organization_today', { rootPath, today, since, seat });
}

/** What identifies each claim one ruling ruled out, and the date it wrote. */
export interface OrganizationRuling {
  claims: string[];
  on: string;
}

/**
 * Says `answer` (a link's slug, or the literal) is how it is. Refused when the claims of `says` that
 * are not ruled out are not the `shown` ones (every answer's `claimIds`). `null` outside the app.
 */
export async function nativeOrganizationRule(
  rootPath: string,
  ruling: { slug: string; says: string; answer: string; shown: readonly string[]; today: string },
): Promise<OrganizationRuling | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationRuling>('organization_rule', { rootPath, ...ruling });
}

/** What saying an answer is not so would do: the claims it marks, and the other answers that stand again. */
export interface RuleOutAsk {
  claims: string[];
  standsAgain: string[];
}

/** Asks what ruling `answer` out would do; refused when its claims are not the `shown` ones (`claimIds`). `null` outside the app. */
export async function nativeOrganizationAskRuleOut(
  rootPath: string,
  ruling: { slug: string; says: string; answer: string; shown: readonly string[]; today: string },
): Promise<RuleOutAsk | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<RuleOutAsk>('organization_ask_rule_out', { rootPath, ...ruling });
}

/**
 * Says `answer` (a link's slug, or the literal) is not so: its claims stay in the file as ruled out.
 * Refused when it would do anything but what `asked` said. `null` outside the app.
 */
export async function nativeOrganizationRuleOut(
  rootPath: string,
  ruling: { slug: string; says: string; answer: string; asked: RuleOutAsk; today: string },
): Promise<OrganizationRuling | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationRuling>('organization_rule_out', { rootPath, ...ruling });
}

/** Undoes one ruling: all the `claims` it ruled out on `on`, or, when one is no longer as it left it, a refusal and no change. */
export async function nativeOrganizationRestore(rootPath: string, slug: string, ruling: OrganizationRuling): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('organization_restore', { rootPath, slug, claims: ruling.claims, on: ruling.on });
}

/** Appends one entry to `organization/_log.md`: `sources` were read at `at` by `writer`. */
export async function nativeOrganizationLogRead(rootPath: string, sources: readonly string[], writer: string, at: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('organization_log_read', { rootPath, sources, writer, at });
}

/** A file a hand write created, and the version it left there. */
export interface HandCreatedFile {
  path: string;
  version: string;
}

/** A file a hand write changed: the version it left, and the one stretch it changed (at byte `at`, `written` where `replaced` was). */
export interface HandChangedFile {
  path: string;
  version: string;
  at: number;
  written: string;
  replaced: string;
}

/** What a hand write did; its Undo hands it back unchanged. */
export interface HandReceipt {
  created: HandCreatedFile[];
  changed: HandChangedFile[];
}

/** A document made by hand: its slug, and the receipt for Undo. */
export interface AddedOrganizationDocument {
  slug: string;
  receipt: HandReceipt;
}

/** A relation made by hand: the note it rests on (`sources/notes/<when>-<n>.md`), and the receipt for Undo. */
export interface AddedOrganizationRelation {
  note: string;
  receipt: HandReceipt;
}

/** The basis a person may give a relation by hand: never `written`. */
export type HandBasis = Exclude<Basis, 'written'>;

/** Adds a document of `type` titled `title`, with no claims, on `today`; `null` outside the app. */
export async function nativeOrganizationAddDocument(
  rootPath: string,
  document: { type: OrganizationType; title: string; today: string },
): Promise<AddedOrganizationDocument | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AddedOrganizationDocument>('organization_add_document', { rootPath, ...document });
}

/** The relations a document of `fromType` may say of one of `toType`, in the shape's order; `null` outside the app. */
export async function nativeOrganizationRelationChoices(
  fromType: OrganizationType,
  toType: OrganizationType,
): Promise<string[] | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<string[]>('organization_relation_choices', { fromType, toType });
}

/**
 * States that `from` `says` `to`, `said` by the role `by` or `seen`, on `when`, in one `sentence`:
 * the note, the claim quoting it and the read log entry are written together. A promise closes the same way:
 * it says `state`, and `to` is `done` or `dropped`. `null` outside the app.
 */
export async function nativeOrganizationAddRelation(
  rootPath: string,
  relation: {
    from: string;
    says: string;
    to: string;
    basis: HandBasis;
    by: string | null;
    when: string;
    sentence: string;
    today: string;
  },
): Promise<AddedOrganizationRelation | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AddedOrganizationRelation>('organization_add_relation', { rootPath, ...relation });
}

/** A measure's value made by hand: the note it rests on, the measure's name as the reading carries it, and the receipt for Undo. */
export interface AddedOrganizationReading {
  note: string;
  name: string;
  receipt: HandReceipt;
}

/**
 * States that `goal`'s measure `name` was `value` (as typed) on `when`, `said` by the role `by` or
 * `seen`, over `sample` cases when given, in one `sentence`: the note, the reading quoting it and
 * the read log entry are written together. A name the goal has no measure of makes one. `null`
 * outside the app.
 */
export async function nativeOrganizationAddReading(
  rootPath: string,
  reading: {
    goal: string;
    name: string;
    value: string;
    basis: HandBasis;
    by: string | null;
    when: string;
    sample: string | null;
    sentence: string;
    today: string;
  },
): Promise<AddedOrganizationReading | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AddedOrganizationReading>('organization_add_reading', { rootPath, ...reading });
}

/**
 * Sets `goal`'s measure `name`, which has no target, to be `bound` `value` (as typed), judged on
 * `judged` when given, as told by the role `by` (`said`) or `seen` today, in one `sentence`: the
 * note, the target quoting it and the read log entry are written together, and answer as a value
 * does. `null` outside the app.
 */
export async function nativeOrganizationSetTarget(
  rootPath: string,
  target: {
    goal: string;
    name: string;
    bound: 'at_most' | 'at_least';
    value: string;
    judged: string | null;
    basis: HandBasis;
    by: string | null;
    sentence: string;
    today: string;
  },
): Promise<AddedOrganizationReading | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<AddedOrganizationReading>('organization_set_target', { rootPath, ...target });
}

/** Undoes a hand write while every file it names is still the version it left. */
export async function nativeOrganizationUndoHandWrite(rootPath: string, receipt: HandReceipt): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('organization_undo_hand_write', { rootPath, receipt });
}

export type OrganizationErrorCode =
  | 'organization-file-changed'
  | 'organization-not-utf8'
  | 'organization-not-a-document'
  | 'organization-ruling-refused'
  | 'organization-hand-type'
  | 'organization-hand-title'
  | 'organization-hand-title-taken'
  | 'organization-hand-basis'
  | 'organization-hand-written-by-hand'
  | 'organization-hand-speaker'
  | 'organization-hand-when'
  | 'organization-hand-sentence'
  | 'organization-hand-not-a-document'
  | 'organization-hand-relation'
  | 'organization-hand-same'
  | 'organization-hand-judged'
  | 'organization-hand-claims-layout'
  | 'organization-hand-no-free-name'
  | 'organization-hand-receipt'
  | 'organization-hand-changed-since'
  | 'organization-hand-not-a-goal'
  | 'organization-hand-measure-name'
  | 'organization-hand-not-a-number'
  | 'organization-hand-sample'
  | 'organization-hand-not-a-measure'
  | 'organization-hand-has-target'
  | 'organization-hand-bound'
  | 'organization-hand-judged-day'
  | 'organization-hand-half-written';

const ERROR_CODES: readonly OrganizationErrorCode[] = [
  'organization-file-changed',
  'organization-not-utf8',
  'organization-not-a-document',
  'organization-ruling-refused',
  'organization-hand-type',
  'organization-hand-title',
  'organization-hand-title-taken',
  'organization-hand-basis',
  'organization-hand-written-by-hand',
  'organization-hand-speaker',
  'organization-hand-when',
  'organization-hand-sentence',
  'organization-hand-not-a-document',
  'organization-hand-relation',
  'organization-hand-same',
  'organization-hand-judged',
  'organization-hand-claims-layout',
  'organization-hand-no-free-name',
  'organization-hand-receipt',
  'organization-hand-changed-since',
  'organization-hand-not-a-goal',
  'organization-hand-measure-name',
  'organization-hand-not-a-number',
  'organization-hand-sample',
  'organization-hand-not-a-measure',
  'organization-hand-has-target',
  'organization-hand-bound',
  'organization-hand-judged-day',
  'organization-hand-half-written',
];

const isOrganizationErrorCode = (code: string | null): code is OrganizationErrorCode =>
  code !== null && (ERROR_CODES as readonly string[]).includes(code);

/**
 * The code a command refused with, or `null` for any other failure. A Tauri command rejects with
 * the string `<code>` or `<code>: <detail>`; a coded failure carries its code.
 */
export function organizationErrorCode(error: unknown): OrganizationErrorCode | null {
  const code = failureCodeOf(error);
  if (isOrganizationErrorCode(code)) return code;
  if (typeof error !== 'string') return null;
  return ERROR_CODES.find((known) => error.startsWith(`${known}:`)) ?? null;
}
