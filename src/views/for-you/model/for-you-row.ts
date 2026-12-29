import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import type { ChatWaitCard } from '@/shared/lib/agent-chat/chat-waits';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { compareText } from '@/shared/lib/locale-text/text-order';
import type { AutoPullNeed } from '@/shared/lib/git/auto-pull';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import type { ConceptLabel, KeptQuestion, RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';

/** What an Atlas agent asked to do, by the permission it needs (`ask-summary.ts`). */
export type ForYouAskAction = 'execute' | 'edit' | 'delete' | 'read' | 'other';

/** The only answers this page sends to a request: never `allow_always`, never a mode change. */
export type RequestChoice = 'allow_once' | 'reject_once';

/** An Atlas agent stopped on a permission card in a dock of this folder. */
export interface ForYouAskRow {
  kind: 'ask';
  /** The wait's own key in `chatWaits`: its conversation and request. */
  key: string;
  agent: string;
  action: ForYouAskAction;
  /** The file or concept the ask names; `null` when it names none. */
  target: string | null;
  /** The whole command the request would run; `null` when it runs none or cannot be read whole. */
  command: string | null;
  /** The folder the agent says a command runs in, whether or not it reads whole; `null` when it does not say. */
  cwd: string | null;
  /** The open folder whose agent asks. */
  root?: string;
  /** What the card holds when its turn has already ended, so that a press writes it; `null` for any other ask. */
  card: ChatWaitCard | null;
  /** Asked in the agent's own terminal: no card stands for it, and its answers are the program's. */
  isInTerminal?: boolean;
  /** The whole path a read outside the folder asks for; `null` for any other ask. */
  path: string | null;
  /**
   * Where it is answered: `here`, with that request's own `allow_once` or `reject_once`; `there`, in
   * its conversation; `reading` until Rust says whether the command shows whole.
   */
  answer: 'reading' | 'here' | 'there';
  /** The person's request that started the turn, as they wrote it; `null` when none was kept. */
  request: string | null;
  since: number;
  /** The screen and dock that hold the card. */
  door: AppAddress;
}

/** A Claude Code session waiting in a worktree of the folder's repository; Atlas never reads its question. */
export interface ForYouSessionRow {
  kind: 'session';
  worktreeId: string;
  /** The worktree's folder name, as Workshop names it in a sentence. */
  worktree: string;
  /** The worktree's branch and full path, from the worktree list; `null` when the list has neither. */
  branch: string | null;
  path: string | null;
  state: 'approval' | 'answer';
  /** When this page first saw it waiting: the list gives no start, so the age is a lower bound. */
  firstSeenMs: number;
}

/** A concept document kept for a person (`review_state: human_decides`), its open questions folded in. */
export interface ForYouKeptRow extends ConceptLabel {
  kind: 'kept';
  slug: string;
  note: string | null;
  questions: readonly KeptQuestion[];
  /** What the document says of the concept; `null` when the read held no entry for it. */
  document: RowDocument | null;
}

/** A question a concept document asks, outside any kept document. */
export interface ForYouQuestionRow extends ConceptLabel {
  kind: 'question';
  slug: string;
  line: number | null;
  statement: string;
  document: RowDocument | null;
  /** Nothing else stays open in the document's uncertainty section. */
  lastOpen?: boolean;
  /** The question as it stood when its answer was sent, for a row whose answer is on its way or has landed. */
  asSent?: ForYouQuestionRow;
  /** Its document no longer asks it: the row stays to show what became of the answer or, with no `asSent`, to hold the words typed for it. */
  left?: boolean;
  /**
   * Set on a `left` row once its document, read after the turn ended, asks the question nowhere or is
   * set aside: an answer cannot be sent. `words`: the person has some typed for it, which only they may discard.
   */
  gone?: 'words' | 'empty';
  /** Its document waits for the person's own decision, so no agent may write an answer there. */
  setAside?: boolean;
  /** 2 and up for a question the document asks again in the same words. */
  copy?: number;
}

/** A Harness › Improve proposal waiting for Keep or Not now. */
export interface ForYouHarnessRow {
  kind: 'harness';
  proposal: HarnessImproveProposal;
}

/** A change of Atlas whose ending it has no record of, as it closed on the way. */
export interface ForYouCutOffRow {
  kind: 'cutOff';
  cutOff: CutOffAct;
}

/** Auto-pull of the open folder's repository goes on only once the person does something in Git. */
export interface ForYouAutoPullRow {
  kind: 'autoPull';
  need: AutoPullNeed;
}

/** A wait only the person can end is told once it has lasted; what failed is told at once. */
export const autoPullAsk = ({ state }: AutoPullNeed) => (state.kind === 'sign-in' ? 'signIn' : state.kind === 'stopped' ? 'stopped' : 'waits');

export type ForYouRow = ForYouAutoPullRow | ForYouAskRow | ForYouSessionRow | ForYouKeptRow | ForYouQuestionRow | ForYouHarnessRow | ForYouCutOffRow;

/** Every copy of a question in one document answers to this; never its line, which an agent writing elsewhere in the document moves while the person types. */
export const questionKey = (question: { slug: string; statement: string }): string => `question:${question.slug}:${question.statement}`;

/** Whether the row of this key asks the question, whichever copy of it the row is. */
export const asksQuestion = (rowKey: string | null, question: { slug: string; statement: string }): boolean =>
  rowKey !== null && (rowKey === questionKey(question) || rowKey.startsWith(`${questionKey(question)}#`));

/** One key per row across every source, stable while the row waits. */
export function forYouRowKey(row: ForYouRow): string {
  switch (row.kind) {
    case 'ask':
      return `ask:${row.key}`;
    case 'session':
      return `session:${row.worktreeId}`;
    case 'kept':
      return `kept:${row.slug}`;
    case 'question':
      return `${questionKey(row)}${row.copy ? `#${row.copy}` : ''}`;
    case 'harness':
      return `harness:${row.proposal.kind}`;
    case 'autoPull':
      return `autoPull:${row.need.folders.join(':')}`;
    case 'cutOff':
      return `cutOff:${row.cutOff.id}:${row.cutOff.n}`;
  }
}

/** When the row began to wait, where its source says; a document's question says nothing of when. */
export function forYouWaitingSince(row: ForYouRow): number | null {
  switch (row.kind) {
    case 'ask':
      return row.since;
    case 'session':
      return row.firstSeenMs;
    case 'harness':
      return Number.isFinite(row.proposal.triggerAtMs) && row.proposal.triggerAtMs > 0 ? row.proposal.triggerAtMs : null;
    case 'autoPull':
      return row.need.state.kind === 'sign-in' ? Date.parse(row.need.state.sinceAt) : null;
    case 'cutOff':
      return row.cutOff.atMs > 0 ? row.cutOff.atMs : null;
    default:
      return null;
  }
}

export interface ForYouSources {
  asks: readonly ForYouAskRow[];
  sessions: readonly ForYouSessionRow[];
  kept: readonly ForYouKeptRow[];
  questions: readonly ForYouQuestionRow[];
  proposals: readonly HarnessImproveProposal[];
  cutOff: readonly CutOffAct[];
  pulls?: readonly AutoPullNeed[];
}

export interface ForYouGroups {
  /** Agents stopped mid-turn, the longest wait first. */
  stopped: ForYouRow[];
  /** Changes of Atlas with no recorded ending, the newest first. */
  cutOff: ForYouRow[];
  /** Auto-pull, held until the person does something: one at most. */
  autoPull: ForYouRow[];
  /** Questions by concept. */
  questions: ForYouRow[];
  /** Documents kept for the person's own decision, by concept. */
  kept: ForYouRow[];
  /** Harness › Improve proposals, in Improve's order. */
  harness: ForYouRow[];
}

/** The groups in the order the queue draws them, which is also the order J and K walk. */
export const FOR_YOU_GROUP_ORDER = ['stopped', 'cutOff', 'autoPull', 'questions', 'kept', 'harness'] as const satisfies readonly (keyof ForYouGroups)[];

const bySince = (a: { since: number }, b: { since: number }) => a.since - b.since;

/**
 * The page's groups. A question of a kept document is in that row's detail, never a row of
 * its own, so one document never asks twice; one the person has words typed for, or stands in, asks nothing.
 */
export function forYouGroups(sources: ForYouSources): ForYouGroups {
  const stopped = [
    ...sources.asks.map((row) => ({ row: row as ForYouRow, since: row.since })),
    ...sources.sessions.map((row) => ({ row: row as ForYouRow, since: row.firstSeenMs })),
  ]
    .sort(bySince)
    .map(({ row }) => row);
  const keptSlugs = new Set(sources.kept.map((row) => row.slug));
  const kept = [...sources.kept].sort((a, b) => compareText(a.slug, b.slug));
  const questions = sources.questions
    .filter((row) => !keptSlugs.has(row.slug) || row.gone === 'words' || (row.gone === 'empty' && !row.asSent))
    .map((row, order) => ({ row, order }))
    .sort((a, b) => compareText(a.row.slug, b.row.slug) || (a.row.line ?? Infinity) - (b.row.line ?? Infinity) || a.order - b.order)
    .map(({ row }) => row);
  const harness = sources.proposals.map((proposal): ForYouHarnessRow => ({ kind: 'harness', proposal }));
  const cutOff = sources.cutOff.map((one): ForYouCutOffRow => ({ kind: 'cutOff', cutOff: one })).sort((a, b) => b.cutOff.atMs - a.cutOff.atMs);
  const autoPull = (sources.pulls ?? []).map((need): ForYouAutoPullRow => ({ kind: 'autoPull', need }));
  return { stopped, cutOff, autoPull, questions, kept, harness };
}

/** How many rows wait, of each kind, and how long the oldest decision with a known start has waited. */
export interface ForYouHead {
  count: number;
  stopped: number;
  cutOff: number;
  autoPull: number;
  questions: number;
  kept: number;
  harness: number;
  /** The oldest wait outside the stopped agents, who say their own; `null` when none has a start. */
  longestMs: number | null;
}

/** `isAnswered` names the questions the person has dealt with, whose rows stay and wait for nothing. */
export function forYouHead(all: ForYouGroups, nowMs: number, isAnswered: (row: ForYouRow) => boolean = () => false): ForYouHead {
  const groups = { ...all, questions: all.questions.filter((row) => !isAnswered(row)) };
  const decisions = [...groups.cutOff, ...groups.autoPull, ...groups.questions, ...groups.kept, ...groups.harness];
  const starts = decisions.map(forYouWaitingSince).filter((since): since is number => since !== null);
  return {
    count: groups.stopped.length + decisions.length,
    stopped: groups.stopped.length,
    cutOff: groups.cutOff.length,
    autoPull: groups.autoPull.length,
    questions: groups.questions.length,
    kept: groups.kept.length,
    harness: groups.harness.length,
    longestMs: starts.length ? Math.max(0, nowMs - Math.min(...starts)) : null,
  };
}

/** The age two or more rows all read, so their group says it once; `null` when any differs. */
export function sharedAge(rows: readonly ForYouRow[], ageOf: (since: number) => string): string | null {
  if (rows.length < 2) return null;
  const ages = new Set(rows.map((row) => {
    const since = forYouWaitingSince(row);
    return since === null ? null : ageOf(since);
  }));
  const [age = null] = ages;
  return ages.size === 1 ? age : null;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** A wait in the largest whole unit that reads at a glance: minutes under an hour, hours under two days, then days. */
export function waitAge(ms: number, locale: string): string {
  const [value, unit] =
    ms < HOUR_MS ? [Math.max(1, Math.floor(ms / MINUTE_MS)), 'minute'] : ms < 2 * DAY_MS ? [Math.floor(ms / HOUR_MS), 'hour'] : [Math.floor(ms / DAY_MS), 'day'];
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value);
}

/**
 * How strongly a row's age is drawn: under a day it recedes, from a day it reads, from a week it
 * leads. A stopped agent is `stopped` whatever its age, since a minute's block outranks a week's
 * proposal.
 */
export type WaitWeight = 'fresh' | 'days' | 'week' | 'stopped';

export function waitWeight(row: ForYouRow, waitedMs: number | null): WaitWeight | null {
  if (row.kind === 'ask' || row.kind === 'session') return 'stopped';
  if (waitedMs === null) return null;
  return waitedMs < DAY_MS ? 'fresh' : waitedMs < 7 * DAY_MS ? 'days' : 'week';
}

/** What a document row calls its concept: the name Rust read, else the slug's last part. */
export function conceptNameOf(row: ForYouKeptRow | ForYouQuestionRow): string {
  return row.name ?? row.slug.split('/').at(-1) ?? row.slug;
}
