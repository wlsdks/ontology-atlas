import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { useReviewMark } from '@/features/vault-ontology';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { gitRecheckCauses, gitRecheckCommit, gitRecheckState, gitRecheckUndo } from '@/shared/lib/git/tauri-recheck';
import { readTauriVaultText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { Recheck, RecheckRow } from './recheck';
import { rowKey, triageRecheck, type RecheckCauseInfo, type RecheckTriage, type TierName } from './recheck-triage';
import { settleStillTrue, undoStillTrue, type SettleBridge, type SettledPress } from './recheck-settle';
import { domainTitles } from './use-change-digest';

const NO_DOCS: readonly VaultDoc[] = [];
const NO_CAUSES: ReadonlyMap<string, RecheckCauseInfo> = new Map();
const NO_PRESSES: Record<string, ScopedPress> = {};

/** Where a press was made, so its line and Undo stay there after its rows leave the list. */
export interface PressPlace {
  groupKey: string;
  tier: TierName;
  /** The group's title and meta as they read at the press. */
  title: string;
  meta: string;
}

/** A press that committed, kept under the row or group it was made from so its Undo stays there. */
export interface ScopedPress extends SettledPress {
  names: string[];
  place: PressPlace;
}

/** What the last press or Undo from a row or group could not do. */
export type BoardNotice =
  | { kind: 'edited'; keys: string[] }
  | { kind: 'held'; reason: 'branch' | 'git'; detail: string }
  | { kind: 'head-moved' }
  | { kind: 'refused'; detail: string }
  | { kind: 'undo-refused'; detail: string };

export interface RecheckBoard {
  triage: RecheckTriage;
  /** Rows settled in this session and not undone, so no longer listed. */
  settled: number;
  /** Rows a person checked that stay listed: their file is still gone, or their document is not committed yet. */
  checked: number;
  /** Causes are being read: until then every row stands in the first tier. */
  readingCauses: boolean;
  /** Git refused the read of the commits behind the rows: they stand without their subjects. */
  causesUnread: boolean;
  areaOf: (row: RecheckRow) => string | null;
  presses: Readonly<Record<string, ScopedPress>>;
  notices: Readonly<Record<string, BoardNotice>>;
  /** Scopes whose press or Undo is running. */
  busy: ReadonlySet<string>;
  canWrite: boolean;
  settle: (scope: string, rows: readonly RecheckRow[], place: PressPlace) => void;
  undo: (scope: string) => void;
  /** Writes the person's review of the row's document; `message` says what that changes here. */
  check: (row: RecheckRow, message?: string) => void;
  /** Takes back a review written in this run; null when the row carries none. */
  uncheckOf: (row: RecheckRow) => (() => void) | null;
  checking: boolean;
}

function newPassId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Recheck's state over the folder's recheck list: the change behind each stale concept, read once
 * per set of commits; the two tiers; and the presses of Still true made here, kept for the session so
 * their Undo and the progress survive a visit to a document.
 */
export function useRecheckBoard(recheck: Recheck, reviews: ReturnType<typeof useReviewMark>): RecheckBoard {
  const vault = useLocalVaultState('handle', 'manifest');
  const identity = useVaultSessionIdentityScope();
  const locale = useLocale();
  const rootPath = vault.handle ? (getTauriVaultRootPath(vault.handle) ?? null) : null;
  const docs = vault.manifest?.docs ?? NO_DOCS;

  const commits = useMemo(() => {
    const named = new Set<string>();
    for (const group of recheck.groups) for (const row of group.rows) if (row.commit) named.add(row.commit);
    return [...named].sort();
  }, [recheck]);
  const commitsKey = rootPath ? `${rootPath}\0${commits.join(',')}` : '';
  const [causes, setCauses] = useState<{ key: string; map: ReadonlyMap<string, RecheckCauseInfo>; unread?: boolean }>({ key: '', map: NO_CAUSES });
  useEffect(() => {
    if (!rootPath || commits.length === 0) return;
    let live = true;
    void gitRecheckCauses(rootPath, commits).then(
      (answer) => {
        if (live) setCauses({ key: commitsKey, map: new Map((answer ?? []).map((cause) => [cause.commit, { subject: cause.subject, committedAt: cause.committedAt }])) });
      },
      () => {
        if (live) setCauses({ key: commitsKey, map: NO_CAUSES, unread: true });
      },
    );
    return () => {
      live = false;
    };
  }, [commits, commitsKey, rootPath]);
  const causeMap = causes.key === commitsKey ? causes.map : NO_CAUSES;
  const readingCauses = commits.length > 0 && rootPath !== null && causes.key !== commitsKey;
  const causesUnread = causes.key === commitsKey && causes.unread === true;

  const [presses, setPresses] = useArrivalMemory<Record<string, ScopedPress>>(`${identity}:recheck-presses`, NO_PRESSES);
  const pressesRef = useRef(presses);
  useEffect(() => {
    pressesRef.current = presses;
  }, [presses]);
  const [notices, setNotices] = useState<Record<string, BoardNotice>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const hidden = useMemo(() => new Set(Object.values(presses).flatMap((press) => press.rows.map((row) => row.key))), [presses]);
  const triage = useMemo(() => triageRecheck(recheck, causeMap, locale, hidden), [recheck, causeMap, locale, hidden]);

  const areaBySlug = useMemo(() => {
    const slugs = new Map<string, string>();
    for (const group of recheck.groups) for (const row of group.rows) if (row.docSlug) slugs.set(row.docSlug, row.name);
    return domainTitles(slugs, docs, locale);
  }, [docs, locale, recheck]);
  const areaOf = useCallback((row: RecheckRow) => (row.docSlug ? (areaBySlug.get(row.docSlug) ?? null) : null), [areaBySlug]);

  const bridge = useMemo<SettleBridge | null>(() => (rootPath ? {
    state: () => gitRecheckState(rootPath),
    read: (path) => readTauriVaultText(rootPath, path),
    commit: (input) => gitRecheckCommit({ vaultPath: rootPath, ...input }),
    undo: (input) => gitRecheckUndo({ vaultPath: rootPath, ...input }),
  } : null), [rootPath]);

  const running = useRef(new Set<string>());
  const run = useCallback(async (scope: string, work: () => Promise<void>) => {
    if (running.current.has(scope)) return;
    running.current.add(scope);
    setBusy(new Set(running.current));
    try {
      await work();
    } finally {
      running.current.delete(scope);
      setBusy(new Set(running.current));
    }
  }, []);
  const notice = useCallback((scope: string, next: BoardNotice | null) => {
    setNotices((previous) => {
      const { [scope]: _dropped, ...rest } = previous;
      return next ? { ...rest, [scope]: next } : rest;
    });
  }, []);

  const settle = useCallback((scope: string, rows: readonly RecheckRow[], place: PressPlace) => {
    if (!bridge) return;
    const targets = rows.filter((row) => row.docSlug !== null).map((row) => ({ key: rowKey(row), docSlug: row.docSlug! }));
    const nameOf = new Map(rows.map((row) => [rowKey(row), row.name]));
    void run(scope, async () => {
      const outcome = await settleStillTrue(bridge, targets, newPassId());
      if (outcome.kind === 'settled') {
        const press = { ...outcome.press, names: outcome.press.rows.map((row) => nameOf.get(row.key) ?? row.key), place };
        setPresses({ ...pressesRef.current, [scope]: press });
      }
      const edited = outcome.kind === 'settled' || outcome.kind === 'edited' ? outcome.edited : [];
      if (outcome.kind === 'settled' || outcome.kind === 'edited') notice(scope, edited.length > 0 ? { kind: 'edited', keys: edited } : null);
      else notice(scope, outcome);
    });
  }, [bridge, notice, run, setPresses]);

  const undo = useCallback((scope: string) => {
    const press = pressesRef.current[scope];
    if (!bridge || !press) return;
    void run(scope, async () => {
      const outcome = await undoStillTrue(bridge, press);
      if (outcome.kind === 'refused') {
        notice(scope, { kind: 'undo-refused', detail: outcome.detail });
        return;
      }
      const { [scope]: _undone, ...rest } = pressesRef.current;
      const left = press.rows.filter((row) => !outcome.keys.includes(row.key));
      setPresses(left.length > 0 ? { ...rest, [scope]: { ...press, rows: left } } : rest);
      notice(scope, null);
    });
  }, [bridge, notice, run, setPresses]);

  const docOf = useCallback((row: RecheckRow) => (row.docSlug === null ? undefined : docs.find((doc) => doc.slug === row.docSlug)), [docs]);
  const { confirm, undo: undoReview, undoable, marks } = reviews;
  const check = useCallback((row: RecheckRow, message?: string) => {
    const doc = docOf(row);
    if (doc) void confirm(doc, { waited: row.reason !== 'stale', message, name: row.name });
  }, [confirm, docOf]);
  const uncheckOf = useCallback((row: RecheckRow) => {
    const doc = docOf(row);
    return doc && undoable(doc) ? () => void undoReview(doc.slug) : null;
  }, [docOf, undoReview, undoable]);
  const { checked, listed } = useMemo(() => {
    const rows = [triage.first, triage.tidy].flatMap((tier) => tier.groups.flatMap((group) => group.rows));
    return { checked: rows.filter((row) => row.checkedOn !== undefined).length, listed: new Set(rows.map((row) => row.docSlug)) };
  }, [triage]);
  const reviewedAway = Object.entries(marks).filter(([slug, mark]) => mark.settled && !listed.has(slug)).length;

  return { triage, settled: hidden.size + reviewedAway, checked, check, uncheckOf, checking: reviews.busy, readingCauses, causesUnread, areaOf, presses, notices, busy, canWrite: bridge !== null, settle, undo };
}
