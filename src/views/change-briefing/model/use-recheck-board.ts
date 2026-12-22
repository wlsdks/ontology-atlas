import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { ownWrite, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { useReviewMark } from '@/features/vault-ontology';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { gitRecheckCauses, gitRecheckCommit, gitRecheckState, gitRecheckUndo } from '@/shared/lib/git/tauri-recheck';
import { readTauriVaultText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { Recheck, RecheckRow } from './recheck';
import { rowKey, rowStand, triageRecheck, withReturned, type RecheckCauseInfo, type RecheckTriage, type TierName } from './recheck-triage';
import { settleStillTrue, undoStillTrue, type SettleBridge, type SettledPress } from './recheck-settle';
import { domainTitles } from './use-change-digest';

const NO_DOCS: readonly VaultDoc[] = [];
const NO_CAUSES: ReadonlyMap<string, RecheckCauseInfo> = new Map();
/**
 * How long the list stands still before a press in it counts: longer than a double press takes, so
 * the second one never marks the row that has just come into the first one's place.
 */
const STANDS_FOR_MS = 600;
const NO_PRESSES: Record<string, ScopedPress> = {};
const NO_ROWS: readonly RecheckRow[] = [];
/** How long an undone row stands on its own word: longer than the list takes to be read again, which then lists it. */
const RETURNS_WITHIN_MS = 30_000;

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
  /** The rows it settled, so its Undo lists them at once. */
  listed: readonly RecheckRow[];
  place: PressPlace;
}

/** What the last press or Undo from a row or group could not do. */
export type BoardNotice =
  | { kind: 'edited'; keys: string[]; unread: string[] }
  | { kind: 'held'; reason: 'branch' | 'git'; detail: string }
  | { kind: 'head-moved' }
  | { kind: 'refused'; detail: string }
  | { kind: 'failed'; detail: string }
  | { kind: 'undo-refused'; detail: string };

export interface RecheckBoard {
  triage: RecheckTriage;
  /** Rows settled in this session and not undone, so no longer listed. */
  settled: number;
  /** Rows a person checked that stay listed: their file is still gone, or their document is not committed yet. */
  checked: number;
  /** The causes of some rows are being read: until then those stand in the first tier, under Other changes. */
  readingCauses: boolean;
  /** No cause is known yet, so the rows have no groups to stand in. */
  ungrouped: boolean;
  /** Git refused the read of the commits behind the rows: they stand without their subjects. */
  causesUnread: boolean;
  areaOf: (row: RecheckRow) => string | null;
  presses: Readonly<Record<string, ScopedPress>>;
  notices: Readonly<Record<string, BoardNotice>>;
  /** Scopes whose press or Undo is running. */
  busy: ReadonlySet<string>;
  canWrite: boolean;
  /** The rows have stood as they are for long enough to be read. Until then `settle` and `check` do nothing. */
  steady: boolean;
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

const rowsOf = ({ first, tidy }: RecheckTriage) => [first, tidy].flatMap((tier) => tier.groups.flatMap((group) => group.rows));

function useStoodStill(list: string): boolean {
  const [stood, setStood] = useState(list);
  // Rows that come where none stood replace nothing.
  if (stood === '' && list !== '') setStood(list);
  useEffect(() => (stood === list ? undefined : holdFor(() => setStood(list), STANDS_FOR_MS)), [list, stood]);
  return stood === list;
}

/** What is known of the changes behind the rows, for one open folder. */
interface KnownCauses {
  root: string | null;
  map: ReadonlyMap<string, RecheckCauseInfo>;
  /** The commits Git was last asked for and could not name; asked again only once they differ. */
  unnamed: string;
}
const NOTHING_KNOWN: KnownCauses = { root: null, map: NO_CAUSES, unnamed: '' };
const unnamedOf = (commits: readonly string[], map: ReadonlyMap<string, RecheckCauseInfo>) => commits.filter((commit) => !map.has(commit)).join(',');

/**
 * Recheck's state over the folder's recheck list: the change behind each stale concept, read once
 * per commit; the two tiers; and the presses of Still true made here, kept for the session so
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
  const [held, setHeld] = useArrivalMemory(`${identity}:recheck-causes`, NOTHING_KNOWN);
  const heldNow = useLatestRef(held);
  /** The commits Git refused to name; a later visit asks for them again. */
  const [refused, setRefused] = useState('');
  const known = held.root === rootPath ? held : NOTHING_KNOWN;
  // A commit never changes, so what is known of it stays, and only the ones not known are asked for.
  const unnamed = unnamedOf(commits, known.map);
  const readingCauses = rootPath !== null && unnamed !== '' && unnamed !== known.unnamed && unnamed !== refused;
  const causesUnread = unnamed !== '' && unnamed === refused;
  useEffect(() => {
    if (!rootPath || !readingCauses) return;
    let live = true;
    const asked = unnamed.split(',');
    void gitRecheckCauses(rootPath, asked).then((answer) => {
      if (!live) return;
      const previous = heldNow.current;
      const map = new Map(previous.root === rootPath ? previous.map : NO_CAUSES);
      for (const { commit, subject, committedAt } of answer ?? []) map.set(commit, { subject, committedAt });
      setHeld({ root: rootPath, map, unnamed: unnamedOf(asked, map) });
    }, () => {
      if (live) setRefused(unnamed);
    });
    return () => {
      live = false;
    };
  }, [heldNow, readingCauses, rootPath, setHeld, unnamed]);
  const causeMap = known.map;

  const [presses, setPresses] = useArrivalMemory<Record<string, ScopedPress>>(`${identity}:recheck-presses`, NO_PRESSES);
  const pressesRef = useRef(presses);
  useEffect(() => {
    pressesRef.current = presses;
  }, [presses]);
  const [returned, setReturned] = useArrivalMemory(`${identity}:recheck-returned`, NO_ROWS);
  useEffect(() => (returned.length === 0 ? undefined : holdFor(() => setReturned(NO_ROWS), RETURNS_WITHIN_MS)), [returned, setReturned]);
  const [notices, setNotices] = useState<Record<string, BoardNotice>>({});
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  const settledRows = useMemo(() => Object.values(presses).flatMap(({ listed, rows }) => {
    const marked = new Set(rows.map((row) => row.key));
    return listed.filter((row) => marked.has(rowKey(row)));
  }), [presses]);
  const hidden = useMemo(() => new Set(settledRows.map(rowStand)), [settledRows]);
  const settledIn = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { place, rows } of Object.values(presses)) counts.set(place.groupKey, (counts.get(place.groupKey) ?? 0) + rows.length);
    return counts;
  }, [presses]);
  const triage = useMemo(() => triageRecheck(withReturned(recheck, returned), causeMap, locale, hidden, settledIn), [recheck, returned, causeMap, locale, hidden, settledIn]);

  const steady = useStoodStill(useMemo(() => rowsOf(triage).map(rowKey).join('\0'), [triage]));
  const steadyNow = useLatestRef(steady);

  const areaBySlug = useMemo(() => {
    const slugs = new Map<string, string>();
    for (const group of recheck.groups) for (const row of group.rows) if (row.docSlug) slugs.set(row.docSlug, row.name);
    return domainTitles(slugs, docs, locale);
  }, [docs, locale, recheck]);
  const areaOf = useCallback((row: RecheckRow) => (row.docSlug ? (areaBySlug.get(row.docSlug) ?? null) : null), [areaBySlug]);

  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const ledger = useMemo(() => ({ markSelfWrite, unmarkSelfWrite }), [markSelfWrite, unmarkSelfWrite]);
  const bridge = useMemo<SettleBridge | null>(() => (rootPath ? {
    state: () => gitRecheckState(rootPath),
    read: (path) => readTauriVaultText(rootPath, path),
    commit: (input) => ownWrite(ledger, input.documents.map((document) => document.path), () => gitRecheckCommit({ vaultPath: rootPath, ...input }), (result) => result && [...result.written, ...result.restored]),
    undo: (input) => ownWrite(ledger, input.paths, () => gitRecheckUndo({ vaultPath: rootPath, ...input }), (result) => result?.undone),
  } : null), [ledger, rootPath]);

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
    if (!bridge || !steadyNow.current) return;
    const targets = rows.filter((row) => row.docSlug !== null).map((row) => ({ key: rowKey(row), docSlug: row.docSlug! }));
    const byKey = new Map(rows.map((row) => [rowKey(row), row]));
    void run(scope, async () => {
      const outcome = await settleStillTrue(bridge, targets, newPassId());
      if (outcome.kind === 'settled') {
        const listed = outcome.press.rows.flatMap(({ key }) => byKey.get(key) ?? []);
        const press = { ...outcome.press, names: listed.map((row) => row.name), listed, place };
        setPresses({ ...pressesRef.current, [scope]: press });
      }
      if (outcome.kind === 'settled' || outcome.kind === 'edited') {
        const unread = outcome.unread.flatMap((key) => byKey.get(key)?.name ?? []);
        notice(scope, outcome.edited.length + unread.length > 0 ? { kind: 'edited', keys: outcome.edited, unread } : null);
      } else notice(scope, outcome);
    });
  }, [bridge, notice, run, setPresses, steadyNow]);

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
      setReturned(press.listed.filter((row) => outcome.keys.includes(rowKey(row))));
      setPresses(left.length > 0 ? { ...rest, [scope]: { ...press, rows: left } } : rest);
      notice(scope, null);
    });
  }, [bridge, notice, run, setPresses, setReturned]);

  const docOf = useCallback((row: RecheckRow) => (row.docSlug === null ? undefined : docs.find((doc) => doc.slug === row.docSlug)), [docs]);
  const { confirm, undo: undoReview, undoable, marks } = reviews;
  const check = useCallback((row: RecheckRow, message?: string) => {
    const doc = steadyNow.current ? docOf(row) : undefined;
    if (doc) void confirm(doc, { waited: row.reason !== 'stale', message, name: row.name });
  }, [confirm, docOf, steadyNow]);
  const uncheckOf = useCallback((row: RecheckRow) => {
    const doc = docOf(row);
    return doc && undoable(doc) ? () => void undoReview(doc.slug) : null;
  }, [docOf, undoReview, undoable]);
  const { checked, listed, settledAway } = useMemo(() => {
    const rows = rowsOf(triage);
    const keys = new Set(rows.map(rowKey));
    const away = new Set(settledRows.map(rowKey).filter((key) => !keys.has(key)));
    return { checked: rows.filter((row) => row.checkedOn !== undefined).length, listed: new Set(rows.map((row) => row.docSlug)), settledAway: away.size };
  }, [settledRows, triage]);
  const reviewedAway = Object.entries(marks).filter(([slug, mark]) => mark.settled && !listed.has(slug)).length;

  return { triage, settled: settledAway + reviewedAway, checked, check, uncheckOf, checking: reviews.busy, readingCauses, ungrouped: readingCauses && causeMap.size === 0, causesUnread, areaOf, presses, notices, busy, canWrite: bridge !== null, steady, settle, undo };
}
