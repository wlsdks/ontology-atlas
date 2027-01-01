import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { cutOffActs, isSameProject, type CutOffActs, type CutOffProject } from '@/shared/lib/acts/tauri-cut-off-acts';
import { chatWaits, type ChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { useBoundCodeFolder } from '@/features/harness-report';
import { statementKey, useDraftedQuestions } from '@/features/question-answer';
import { useMapEvidenceStates, useOntologyInsight, useToReviewCounts, type ToReviewCounts } from '@/features/vault-ontology';
import { useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import type { SettledAnswer } from '@/shared/contract/vault';
import { call } from '@/shared/lib/atlas-client/call';
import type { AutoPullNeed } from '@/shared/lib/git/auto-pull';
import { useAutoPullNews } from '@/shared/lib/git/auto-pull-news';
import { readForYouRows, type ForYouVaultRows } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { readWorkStatus, type AgentSessionRow, type WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';
import { readUntilInTime } from '@/shared/lib/work-status/late-read';
import { useAgentSessions, type SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { useWholeCommands } from '@/shared/lib/work-status/use-whole-commands';

import { askedAgain, withAnsweredRows, withGoneQuestions, type ConceptLabels, type DraftedQuestion, type InHand } from './answered-rows';
import { useSayListedSessions } from './listed-sessions';
import { forgetAnswer, useFolderAnswers, type FolderAnswers } from './sent-answers';
import { useTasksByFolder, type NamedTask } from './started-tasks';
import { useWaitingTaskRows, withWaitingTasks } from './waiting-tasks';
import { withCommandReads } from './with-command-reads';
import type { ForYouAskRow, ForYouKeptRow, ForYouQuestionRow, ForYouSessionRow } from './for-you-row';

/** One source's read: `pending` before its first answer, `failed` when it could not be read. `isLate`: these rows are from before a read that gave none. */
export type SourceRead<T> = { status: 'pending' } | { status: 'ready'; rows: readonly T[]; isLate?: boolean; why?: WhyUnread } | { status: 'failed'; why?: WhyUnread };

/** `programs`: the system did not tell which programs run. `folder`: Atlas may not look into the connected code folder yet. */
export type WhyUnread = 'programs' | 'folder';

export interface ForYouSourceReads {
  asks: readonly ForYouAskRow[];
  sessions: SourceRead<ForYouSessionRow>;
  vault: SourceRead<ForYouKeptRow | ForYouQuestionRow>;
  /** Changes of Atlas with no recorded ending. */
  cutOff: CutOffActs;
  /** Auto-pull of the open folder's repository, where it needs the person. */
  pulls?: readonly AutoPullNeed[];
  /** The worktree names of the Claude Code sessions working now; `null` while the list is not read. */
  working: readonly string[] | null;
  /** What Review lists, asked only while nothing waits here: none until then, `null` while it is read. */
  toReview: ToReviewCounts | null;
  /** The answers its documents hold, asked only while nothing waits here; `null` while they are read. */
  settled: readonly SettledAnswer[] | null;
}

/** The Atlas asks of this folder's docks; a wait from another folder is the notification's, not this list's. */
export function askRowsOf(waits: ReadonlyMap<string, ChatWait>, rootPath: string | null): ForYouAskRow[] {
  if (!rootPath) return [];
  return [...waits].flatMap(([key, wait]) =>
    wait.folderRoot === rootPath && wait.ask && wait.door
      ? [{
          kind: 'ask' as const,
          key,
          agent: wait.agent ?? '',
          action: wait.ask.action,
          target: wait.ask.target,
          command: wait.answer?.kind === 'command' ? wait.answer.command : null,
          cwd: wait.ask.cwd ?? null,
          root: rootPath,
          card: wait.ask.card ?? null,
          ...(wait.ask.isInTerminal ? { isInTerminal: true } : {}),
          path: wait.answer?.kind === 'outsideAccess' ? wait.answer.path : null,
          answer: wait.answer?.kind === 'command' ? 'reading' as const : wait.answer?.kind === 'outsideAccess' ? 'here' as const : 'there' as const,
          request: wait.request ?? null,
          since: wait.since,
          door: wait.door,
        }]
      : [],
  );
}

/** The open folder's path in the app; `null` on the web or without one. */
export function useForYouRootPath(): string | null {
  const { handle } = useLocalVaultState('handle');
  return handle ? getTauriVaultRootPath(handle) ?? null : null;
}

export function useAskRows(rootPath: string | null): readonly ForYouAskRow[] {
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  return useMemo(() => askRowsOf(waits, rootPath), [waits, rootPath]);
}

/** The same, each told against the open folder and the code folder Monitor shows for it. */
function useCutOffActsOf(openFolder: string | null, { root, goneProject, settled }: ReturnType<typeof useBoundCodeFolder>): CutOffActs {
  const acts = useCutOffActs();
  const codeFolder = root ?? (goneProject === null ? openFolder : null);
  const project = useMemo<CutOffProject>(() => ({ openFolder, codeFolder }), [openFolder, codeFolder]);
  useEffect(() => {
    if (settled) cutOffActs.lookFrom(project);
  }, [project, settled]);
  return acts.status === 'ready' && !isSameProject(acts.project, project) ? { status: 'pending' } : acts;
}

/** Another folder's stands on its own list. */
export function useAutoPullNeeds(rootPath: string | null): readonly AutoPullNeed[] {
  const { needsPerson } = useAutoPullNews();
  return useMemo(() => needsPerson.filter(({ folders }) => rootPath !== null && folders.includes(rootPath)), [needsPerson, rootPath]);
}

export const useCutOffActs = (): CutOffActs => useSyncExternalStore(cutOffActs.subscribe, cutOffActs.read, cutOffActs.read);

/** S1's rows as the page's, each with its document: a kept document's questions are its detail, in line order. */
export function vaultRowsOf(read: ForYouVaultRows): (ForYouKeptRow | ForYouQuestionRow)[] {
  const documents = new Map(read.documents.map((document) => [document.slug, document]));
  const shared = (row: { slug: string; name: string | null; domain: string | null }) => ({
    slug: row.slug,
    name: row.name ?? null,
    domain: row.domain ?? null,
    document: documents.get(row.slug) ?? null,
  });
  const asked = new Map<string, number>();
  const inDocument = new Map<string, number>();
  for (const { slug } of read.questions) inDocument.set(slug, (inDocument.get(slug) ?? 0) + 1);
  return [
    ...read.kept.map((row): ForYouKeptRow => ({ kind: 'kept', ...shared(row), note: row.note, questions: row.questions })),
    ...read.questions.map((row): ForYouQuestionRow => {
      const said = statementKey(row);
      const copy = (asked.get(said) ?? 0) + 1;
      asked.set(said, copy);
      return {
        kind: 'question', ...shared(row), line: row.line, statement: row.statement,
        lastOpen: inDocument.get(row.slug) === 1 && documents.get(row.slug)?.unverified.length === 0,
        ...(copy > 1 ? { copy } : {}),
      };
    }),
  ];
}

/** What each folder's waiting concepts were called at the last read that named them, for the app's run. */
const seenLabels = new Map<string, ConceptLabels>();

function labelsAfter(rootPath: string, rows: ForYouVaultRows | null): ConceptLabels {
  const named = [...(rows?.kept ?? []), ...(rows?.questions ?? [])].map(({ slug, name, domain }) => [slug, { name: name ?? null, domain: domain ?? null }] as const);
  const labels = new Map([...(seenLabels.get(rootPath) ?? []), ...named]);
  seenLabels.set(rootPath, labels);
  return labels;
}

/**
 * The documents' rows, read from Rust after the first paint and again whenever the folder's
 * fingerprint or `refreshKey` changes, or an answer settled or was undone; the last rows stay on
 * screen while a new read is out. An answered question stays among them until its result is let go,
 * and one the person has words typed for until those words are sent, moved or discarded. `inHand` is
 * the question whose field they stand in: it does not leave under their hands either.
 */
export function useVaultRows(rootPath: string | null, folderStamp: unknown, refreshKey: number, { turns, sent, answered, stamp }: FolderAnswers, inHand: DraftedQuestion | null = null): SourceRead<ForYouKeptRow | ForYouQuestionRow> {
  const locale = useLocale();
  const [read, setRead] = useState<{ rootPath: string; stamp: string; rows: ForYouVaultRows | null; labels: ConceptLabels; failed: boolean } | null>(null);
  const drafted = useDraftedQuestions(rootPath);
  const documents = useRef(answered);
  useEffect(() => {
    documents.current = [...new Set([...answered, ...[...drafted, ...(inHand ? [inHand] : [])].map(({ slug }) => slug)])];
  });
  useEffect(() => {
    if (!rootPath) return undefined;
    let current = true;
    readForYouRows(rootPath, locale, documents.current).then(
      (rows) => {
        if (current) setRead({ rootPath, stamp, rows, labels: labelsAfter(rootPath, rows), failed: false });
      },
      () => {
        if (current) setRead({ rootPath, stamp, rows: null, labels: new Map(), failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [rootPath, locale, folderStamp, refreshKey, stamp]);
  const shown = useMemo((): SourceRead<ForYouKeptRow | ForYouQuestionRow> => {
    if (!read || read.rootPath !== rootPath) return { status: 'pending' };
    if (read.failed) return { status: 'failed' };
    const now = read.rows;
    if (!now) return { status: 'ready', rows: [] };
    const said = new Map(now.documents.map((document) => [document.slug, document]));
    return { status: 'ready', rows: withGoneQuestions(withAnsweredRows(vaultRowsOf(now), sent, said), { drafted, inHand, documents: said, labels: read.labels, reread: read.stamp === stamp }) };
  }, [read, rootPath, sent, drafted, inHand, stamp]);
  const isReread = read?.stamp === stamp;
  useEffect(() => {
    if (isReread && shown.status === 'ready') askedAgain(shown.rows, turns).forEach(forgetAnswer);
  }, [isReread, shown, turns]);
  return shown;
}

/** `none`: nothing here can wait, which a computer without Claude Code (`notFound`) shares with a read that is off. */
export function sessionReadOf(status: SessionListStatus): 'none' | 'failed' | 'pending' | 'read' {
  switch (status) {
    case 'off':
    case 'unsupported':
    case 'notFound':
      return 'none';
    case 'timedOut':
    case 'late':
    case 'atlasFailed':
    case 'failed':
    case 'unknownForm':
    case 'refused':
      return 'failed';
    case 'pending':
      return 'pending';
    default:
      return 'read';
  }
}

/**
 * When this page first saw each session waiting, by worktree and pid. Kept across visits, so a row
 * keeps its age when the person comes back; a session that stops waiting is forgotten.
 */
const firstSeen = new Map<string, number>();

const waitState = (row: AgentSessionRow): ForYouSessionRow['state'] | null =>
  row.state === 'waitingApproval' ? 'approval' : row.state === 'waitingAnswer' ? 'answer' : null;

export function sessionRowsOf(rows: readonly AgentSessionRow[], worktrees: WorkStatusSnapshot['worktrees'], tasks: ReadonlyMap<string, NamedTask>, nowMs: number, seen: Map<string, number> = firstSeen): ForYouSessionRow[] {
  const waiting = new Set<string>();
  const out = rows.flatMap((row): ForYouSessionRow[] => {
    const state = waitState(row);
    if (!state) return [];
    const id = `${row.worktreeId}:${row.pid}:${state}`;
    waiting.add(id);
    if (!seen.has(id)) seen.set(id, nowMs);
    const worktree = worktrees.find((candidate) => candidate.id === row.worktreeId);
    return [{ kind: 'session', worktreeId: row.worktreeId, worktree: worktree ? folderName(worktree.path) : row.worktreeId, task: (worktree && tasks.get(worktree.path)) ?? null, branch: worktree?.branch ?? null, path: worktree?.path ?? null, state, firstSeenMs: seen.get(id)! }];
  });
  for (const id of seen.keys()) if (!waiting.has(id)) seen.delete(id);
  return out;
}

/** The worktree name of each session working now, one per worktree, in the list's order. */
export function workingWorktreesOf(rows: readonly AgentSessionRow[], worktrees: WorkStatusSnapshot['worktrees']): string[] {
  const names = rows.flatMap((row) => {
    if (row.state !== 'working') return [];
    const worktree = worktrees.find((candidate) => candidate.id === row.worktreeId);
    return [worktree ? folderName(worktree.path) : row.worktreeId];
  });
  return [...new Set(names)];
}

type BoardStatus = WorkStatusSnapshot['status'];
const UNREAD: ReadonlySet<BoardStatus> = new Set(['unreadable', 'git-refused']);
const UNGRANTED: ReadonlySet<BoardStatus> = new Set(['ungranted', 'ungranted-newer']);
/** A connected code folder that is not granted may hold agents that wait. */
const UNREAD_WHERE_CONNECTED: ReadonlySet<BoardStatus> = new Set([...UNREAD, ...UNGRANTED]);

interface SessionsRead {
  read: SourceRead<ForYouSessionRow>;
  working: readonly string[] | null;
}

/**
 * Claude Code sessions waiting in the repository Work shows, asked only while this page is mounted
 * and the session-list switch is on (`surface-exceptions-workshop.md`, fifth exception). The
 * worktree list is read once per visit, for each row's worktree name.
 */
export function useSessionRows(codeFolder: string | null, openFolder: string | null = null, grants: number = 0): SessionsRead {
  const listed = useSessionsRead(codeFolder, openFolder === null || codeFolder === openFolder ? UNREAD : UNREAD_WHERE_CONNECTED, grants);
  const waiting = useWaitingTaskRows(openFolder, codeFolder);
  const sessions = useMemo(() => withTasksHeard(listed, waiting), [listed, waiting]);
  useSayListedSessions(sessions.read.status === 'ready' ? sessions.read.rows.length : null);
  return sessions;
}

/** A list that could not be read hides no task Atlas itself heard ask. */
function withTasksHeard(listed: SessionsRead, waiting: readonly ForYouSessionRow[]): SessionsRead {
  if (waiting.length === 0) return listed;
  const { read } = listed;
  if (read.status === 'ready') return { ...listed, read: { ...read, rows: withWaitingTasks(read.rows, waiting) } };
  return { ...listed, read: { status: 'ready', rows: waiting, ...(read.status === 'failed' && { isLate: true, ...(read.why && { why: read.why }) }) } };
}

function useSessionsRead(rootPath: string | null, unread: ReadonlySet<BoardStatus>, grants: number): SessionsRead {
  const listOn = useSessionListReadEnabled();
  const namesOn = useSessionNamesEnabled();
  const [snapshot, setSnapshot] = useState<{ rootPath: string; snapshot: WorkStatusSnapshot | null; isUnread: boolean } | null>(null);
  useEffect(() => {
    if (!rootPath || !listOn) return undefined;
    const sayUnread = () => setSnapshot({ rootPath, snapshot: null, isUnread: true });
    return readUntilInTime({
      read: () => readWorkStatus(rootPath),
      answered: (answer) => setSnapshot({ rootPath, snapshot: answer, isUnread: false }),
      late: sayUnread,
      failed: sayUnread,
    });
  }, [rootPath, listOn, grants]);
  const held = snapshot && snapshot.rootPath === rootPath ? snapshot.snapshot : null;
  const repository = held?.status === 'ready' ? held.root : null;
  const list = useAgentSessions(repository, listOn, namesOn);
  const worktrees = held?.status === 'ready' ? held.worktrees : null;
  const startedTasks = useTasksByFolder();
  const rows = useMemo(() => (worktrees && startedTasks ? sessionRowsOf(list.rows, worktrees, startedTasks, list.readAtMs) : []), [list.rows, list.readAtMs, startedTasks, worktrees]);
  const working = useMemo(() => (worktrees ? workingWorktreesOf(list.rows, worktrees) : []), [list.rows, worktrees]);
  const refused = list.status === 'refused';
  const answered = sessionReadOf(list.status);
  // A late or refused list leaves the sessions shown as they were; after any other, a session whose last word stands has one.
  const holdsRows = list.status === 'late' || refused ? list.readAtMs > 0 : list.rows.some((row) => row.state !== null);
  const isLate = holdsRows && answered !== 'read' && answered !== 'pending';
  const listRead = isLate ? 'read' : answered;
  if (!listOn || listRead === 'none') return { read: { status: 'ready', rows: [] }, working: null };
  if (snapshot && snapshot.rootPath === rootPath && (snapshot.isUnread || (held && unread.has(held.status)))) return { read: { status: 'failed', ...(held && UNGRANTED.has(held.status) && { why: 'folder' }) }, working: null };
  // A folder outside any repository has no sessions to wait; the shared stage says why elsewhere.
  if (snapshot && snapshot.rootPath === rootPath && held?.status !== 'ready') return { read: { status: 'ready', rows: [] }, working: null };
  if (listRead === 'failed') return { read: { status: 'failed', ...(refused && { why: 'programs' }) }, working: null };
  if (listRead === 'pending' || !worktrees || !startedTasks) return { read: { status: 'pending' }, working: null };
  return { read: { status: 'ready', rows, isLate, ...(refused && { why: 'programs' }) }, working };
}

const isEmpty = (read: SourceRead<unknown>) => read.status === 'ready' && read.rows.length === 0;

const NOT_ASKED: ToReviewCounts = { kind: 'none' };

/** What Review holds, so a page with nothing waiting never reads as all done; none outside a repository. */
function useReviewLeft(nothingWaits: boolean): ToReviewCounts | null {
  const { insight } = useOntologyInsight();
  const nodes = nothingWaits ? insight?.nodes : undefined;
  const evidence = useMapEvidenceStates({ nodes, enabled: nothingWaits });
  const counts = useToReviewCounts(nodes, evidence);
  if (!nothingWaits) return NOT_ASKED;
  return evidence.availability === 'reading' ? null : counts;
}

const NONE_SETTLED: readonly SettledAnswer[] = [];

/** What the folder's documents hold of settled questions, for the calm page alone; the last read stays while a new one is out. */
function useSettledAnswers(rootPath: string | null, folderStamp: unknown): readonly SettledAnswer[] | null {
  const locale = useLocale();
  const [read, setRead] = useState<{ of: string; answers: readonly SettledAnswer[] } | null>(null);
  const of = `${rootPath}\n${locale}`;
  useEffect(() => {
    if (rootPath === null) return undefined;
    let current = true;
    const hold = (answers: readonly SettledAnswer[]) => {
      if (current) setRead({ of, answers });
    };
    // Without them the page still says, truly, that nothing waits.
    void call('vault_settled_answers', { vaultPath: rootPath, locale }).then((reply) => hold(reply.kind === 'ok' ? reply.value : NONE_SETTLED));
    return () => {
      current = false;
    };
  }, [rootPath, locale, folderStamp, of]);
  if (rootPath === null) return NONE_SETTLED;
  return read?.of === of ? read.answers : null;
}

/**
 * The folder whose agents For you tells of: the connected code folder, as Work, else the open one. A connected folder
 * that is gone hides nobody who waits here. `null` until that is known.
 */
export function agentsFolderOf(openFolder: string | null, { root, settled }: Pick<ReturnType<typeof useBoundCodeFolder>, 'root' | 'settled'>): string | null {
  return openFolder !== null && settled ? (root ?? openFolder) : null;
}

/** Every source the page reads: the documents of the open folder, the agents of the code folder; a new `refreshKey` reads the documents again, one more of `grants` the agents. */
export function useForYouSources(refreshKey: number = 0, inHand: InHand | null = null, grants: number = 0): { reads: ForYouSourceReads; rootPath: string | null; agentsFolder: string | null; turns: FolderAnswers['turns'] } {
  const rootPath = useForYouRootPath();
  const answers = useFolderAnswers(rootPath);
  const { manifest } = useLocalVaultState('manifest');
  const waiting = useAskRows(rootPath);
  const whole = useWholeCommands(waiting);
  const asks = useMemo(() => withCommandReads(waiting, whole), [waiting, whole]);
  const vault = useVaultRows(rootPath, manifest, refreshKey, answers, inHand?.rootPath === rootPath ? inHand.question : null);
  const bound = useBoundCodeFolder();
  const agentsFolder = agentsFolderOf(rootPath, bound);
  const sessions = useSessionRows(agentsFolder, rootPath, grants);
  const cutOff = useCutOffActsOf(rootPath, bound);
  const pulls = useAutoPullNeeds(rootPath);
  const nothingWaits = asks.length === 0 && isEmpty(vault) && isEmpty(sessions.read) && pulls.length === 0;
  const toReview = useReviewLeft(nothingWaits);
  const settled = useSettledAnswers(nothingWaits ? rootPath : null, manifest);
  const reads = useMemo<ForYouSourceReads>(
    () => ({ asks, vault, sessions: sessions.read, cutOff, pulls, working: sessions.working, toReview, settled }),
    [asks, vault, sessions.read, sessions.working, cutOff, pulls, toReview, settled],
  );
  return { reads, rootPath, agentsFolder, turns: answers.turns };
}
