import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { useHarnessImprove } from '@/entities/harness-improve';
import { useLocalVaultState } from '@/entities/vault-session';
import { chatWaits, type ChatWait } from '@/features/agent-attention';
import { useHarnessRepository } from '@/features/harness-report';
import { useSessionListReadEnabled, useSessionNamesEnabled } from '@/shared/lib/preferences/work-status-preferences';
import { readForYouRows, type ForYouVaultRows } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { readWorkStatus, type AgentSessionRow, type WorkStatusSnapshot } from '@/shared/lib/work-status/tauri-work-status';
import { useAgentSessions, type SessionListStatus } from '@/shared/lib/work-status/use-agent-sessions';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import type { ForYouAskRow, ForYouKeptRow, ForYouQuestionRow, ForYouSessionRow } from './for-you-row';
import type { HarnessImproveProposal } from '@/shared/lib/harness-improve/tauri-harness-improve';

/** One source's read: `pending` before its first answer, `failed` when it could not be read. */
export type SourceRead<T> = { status: 'pending' } | { status: 'ready'; rows: readonly T[] } | { status: 'failed' };

export interface ForYouSourceReads {
  asks: readonly ForYouAskRow[];
  sessions: SourceRead<ForYouSessionRow>;
  vault: SourceRead<ForYouKeptRow | ForYouQuestionRow>;
  harness: SourceRead<HarnessImproveProposal>;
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

/** S1's rows as the page's: a kept document's questions are its detail, in line order. */
export function vaultRowsOf(read: ForYouVaultRows): (ForYouKeptRow | ForYouQuestionRow)[] {
  return [
    ...read.kept.map((row): ForYouKeptRow => ({ kind: 'kept', slug: row.slug, note: row.note, questions: row.questions.map((question) => question.statement), name: row.name ?? null, domain: row.domain ?? null })),
    ...read.questions.map((row): ForYouQuestionRow => ({ kind: 'question', slug: row.slug, line: row.line, statement: row.statement, name: row.name ?? null, domain: row.domain ?? null })),
  ];
}

/**
 * The documents' rows, read from Rust after the first paint and again whenever the folder's
 * fingerprint or `refreshKey` changes; the last rows stay on screen while a new read is out.
 */
export function useVaultRows(rootPath: string | null, folderStamp: unknown, refreshKey: number = 0): SourceRead<ForYouKeptRow | ForYouQuestionRow> {
  const locale = useLocale();
  const [read, setRead] = useState<{ rootPath: string; read: SourceRead<ForYouKeptRow | ForYouQuestionRow> } | null>(null);
  useEffect(() => {
    if (!rootPath) return undefined;
    let current = true;
    readForYouRows(rootPath, locale).then(
      (rows) => {
        if (current) setRead({ rootPath, read: rows ? { status: 'ready', rows: vaultRowsOf(rows) } : { status: 'ready', rows: [] } });
      },
      () => {
        if (current) setRead({ rootPath, read: { status: 'failed' } });
      },
    );
    return () => {
      current = false;
    };
  }, [rootPath, locale, folderStamp, refreshKey]);
  return read && read.rootPath === rootPath ? read.read : { status: 'pending' };
}

/** The list said it could not be read; `off`, `unsupported` and `noSession` are no failure. */
const SESSION_FAILURES: ReadonlySet<SessionListStatus> = new Set(['notFound', 'timedOut', 'failed', 'unknownForm']);

/**
 * When this page first saw each session waiting, by worktree and pid. Kept across visits, so a row
 * keeps its age when the person comes back; a session that stops waiting is forgotten.
 */
const firstSeen = new Map<string, number>();

const waitState = (row: AgentSessionRow): ForYouSessionRow['state'] | null =>
  row.state === 'waitingApproval' ? 'approval' : row.state === 'waitingAnswer' ? 'answer' : null;

export function sessionRowsOf(rows: readonly AgentSessionRow[], worktrees: WorkStatusSnapshot['worktrees'], nowMs: number, seen: Map<string, number> = firstSeen): ForYouSessionRow[] {
  const waiting = new Set<string>();
  const out = rows.flatMap((row): ForYouSessionRow[] => {
    const state = waitState(row);
    if (!state) return [];
    const id = `${row.worktreeId}:${row.pid}:${state}`;
    waiting.add(id);
    if (!seen.has(id)) seen.set(id, nowMs);
    const worktree = worktrees.find((candidate) => candidate.id === row.worktreeId);
    return [{ kind: 'session', worktreeId: row.worktreeId, worktree: worktree ? folderName(worktree.path) : row.worktreeId, state, firstSeenMs: seen.get(id)! }];
  });
  for (const id of seen.keys()) if (!waiting.has(id)) seen.delete(id);
  return out;
}

/**
 * Claude Code sessions waiting in the folder's repository, asked only while this page is mounted
 * and the session-list switch is on (`surface-exceptions-workshop.md`, fifth exception). The
 * worktree list is read once per visit, for each row's worktree name.
 */
export function useSessionRows(rootPath: string | null): SourceRead<ForYouSessionRow> {
  const listOn = useSessionListReadEnabled();
  const namesOn = useSessionNamesEnabled();
  const [snapshot, setSnapshot] = useState<{ rootPath: string; snapshot: WorkStatusSnapshot | null } | null>(null);
  useEffect(() => {
    if (!rootPath || !listOn) return undefined;
    let current = true;
    readWorkStatus(rootPath).then(
      (answer) => {
        if (current) setSnapshot({ rootPath, snapshot: answer });
      },
      () => {
        if (current) setSnapshot({ rootPath, snapshot: null });
      },
    );
    return () => {
      current = false;
    };
  }, [rootPath, listOn]);
  const held = snapshot && snapshot.rootPath === rootPath ? snapshot.snapshot : null;
  const repository = held?.status === 'ready' ? held.root : null;
  const list = useAgentSessions(repository, listOn, namesOn);
  const worktrees = held?.status === 'ready' ? held.worktrees : null;
  const rows = useMemo(() => (worktrees ? sessionRowsOf(list.rows, worktrees, list.readAtMs) : []), [list.rows, list.readAtMs, worktrees]);
  if (!listOn || list.status === 'off' || list.status === 'unsupported') return { status: 'ready', rows: [] };
  // A folder outside any repository has no sessions to wait; the shared stage says why elsewhere.
  if (snapshot && snapshot.rootPath === rootPath && held?.status !== 'ready') return { status: 'ready', rows: [] };
  if (SESSION_FAILURES.has(list.status)) return { status: 'failed' };
  if (list.status === 'pending') return { status: 'pending' };
  return { status: 'ready', rows };
}

/**
 * Improve's proposals for the folder's repository, read again on every Improve change and on
 * every folder read, so a read that failed recovers with the next one.
 */
export function useHarnessRows(folderStamp: unknown): SourceRead<HarnessImproveProposal> {
  const { load, actions } = useHarnessImprove(useHarnessRepository());
  const { reload } = actions;
  const readStamp = useRef(folderStamp);
  useEffect(() => {
    if (readStamp.current === folderStamp) return;
    readStamp.current = folderStamp;
    reload();
  }, [folderStamp, reload]);
  if (load.status === 'ready') return { status: 'ready', rows: load.state.proposals };
  if (load.status === 'failed') return { status: 'failed' };
  if (load.status === 'loading') return { status: 'pending' };
  return { status: 'ready', rows: [] };
}

/** Every source the page reads, for the open folder; a new `refreshKey` reads the documents again. */
export function useForYouSources(refreshKey: number = 0): ForYouSourceReads & { rootPath: string | null } {
  const rootPath = useForYouRootPath();
  const { manifest } = useLocalVaultState('manifest');
  const asks = useAskRows(rootPath);
  const vault = useVaultRows(rootPath, manifest, refreshKey);
  const sessions = useSessionRows(rootPath);
  const harness = useHarnessRows(manifest);
  return { rootPath, asks, vault, sessions, harness };
}
