import { failureCodeOf } from '@/shared/lib/failures/failure-code';

import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The organization folder's commands (`src-tauri/src/organization/`). Every value here is what the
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
  /** Newest first, five utterances at most. */
  lastWord: MeetingWord[];
  /** The utterances after the first five. */
  lastWordMore: number;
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

/**
 * What the crate finds in an agent leaving `text` at the folder path `path`. `refused` holds only
 * what no later correction can undo (a path outside `organization/`, a changed ruling or reading, a
 * file on disk that cannot be read); `setAside` holds every other problem, which the overview later
 * sets aside without stopping the write.
 */
export interface OrganizationJudgement {
  refused: OrganizationProblem[];
  setAside: OrganizationProblem[];
}

/** The crate's judgement of an agent leaving `text` at `path`; `null` outside the app. */
export async function nativeOrganizationJudgeWrite(rootPath: string, path: string, text: string): Promise<OrganizationJudgement | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationJudgement>('organization_judge_write', { rootPath, path, text });
}

/** The claims one ruling ruled out, by their index in the document, and the date it wrote. */
export interface OrganizationRuling {
  claims: number[];
  on: string;
}

/** Says `answer` (a link's slug, or the literal) is how it is; `null` outside the app. */
export async function nativeOrganizationRule(
  rootPath: string,
  ruling: { slug: string; says: string; answer: string; today: string },
): Promise<OrganizationRuling | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<OrganizationRuling>('organization_rule', { rootPath, ...ruling });
}

/** Undoes one ruling: the `claims` it ruled out on `on`. Answers how many claims were restored. */
export async function nativeOrganizationRestore(rootPath: string, slug: string, ruling: OrganizationRuling): Promise<number> {
  const invoke = getTauriInvoke();
  if (!invoke) return 0;
  return invoke<number>('organization_restore', { rootPath, slug, claims: ruling.claims, on: ruling.on });
}

/** Appends one entry to `organization/_log.md`: `sources` were read at `at` by `writer`. */
export async function nativeOrganizationLogRead(rootPath: string, sources: readonly string[], writer: string, at: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke('organization_log_read', { rootPath, sources, writer, at });
}

export type OrganizationErrorCode =
  | 'organization-file-changed'
  | 'organization-not-utf8'
  | 'organization-not-a-document'
  | 'organization-ruling-refused';

const ERROR_CODES: readonly OrganizationErrorCode[] = [
  'organization-file-changed',
  'organization-not-utf8',
  'organization-not-a-document',
  'organization-ruling-refused',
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
