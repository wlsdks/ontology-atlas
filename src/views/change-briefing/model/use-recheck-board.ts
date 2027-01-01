import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';
import type { VaultDoc } from '@/entities/docs-vault';
import { ownWrite, useLocalVaultActions, useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import type { useReviewMark } from '@/entities/vault-session';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { isPastLook, lookAtGitAgain, useGitLook } from '@/shared/lib/open-vault/git-look';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { gitRecheckCauses, gitRecheckCommit, gitRecheckState, gitRecheckUndo, gitUncommittedPaths, type RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { readTauriVaultText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { ProposedEdit } from '@/features/library-rounds';
import type { Recheck, RecheckRow } from './recheck';
import { movedPartOf, rowChanges, type RowChanges } from './recheck-changes';
import { canMarkStillTrue, changesBehind, commitsBehind, rowKey, rowScope, rowStand, triageRecheck, withReturned, type RecheckCauseInfo, type RecheckTriage } from './recheck-triage';
import { detailOf, documentPath, settleStillTrue, undoStillTrue, type SettleBridge } from './recheck-settle';
import { useTurnWait } from '@/shared/lib/git/repository/turn-wait';
import { useRecheckDesk, type BoardNotice, type DeskState, type PressPlace, type RecheckDesk, type StandingRow } from './recheck-desk';
import { forgetOwnWords } from './own-words';
import { forgetCorrection } from './use-corrections';
import { domainTitles } from './use-change-digest';
import { useStaleNotes } from './use-stale-notes';

const NO_ROWS: readonly RecheckRow[] = [];
const NO_DOCS: readonly VaultDoc[] = [];
const NO_SLUGS: ReadonlySet<string> = new Set();
const NO_CAUSES: ReadonlyMap<string, RecheckCauseInfo> = new Map();
/**
 * How long the list stands still before a press in it counts: longer than a double press takes, so
 * the second one never marks the row that has just come into the first one's place.
 */
const STANDS_FOR_MS = 600;
/** How long an undone row stands on its own word: longer than the list takes to be read again, which then lists it. */
const RETURNS_WITHIN_MS = 30_000;

export interface RecheckBoard {
  triage: RecheckTriage;
  /** Rows settled in this session and not undone, so no longer listed. */
  settled: number;
  /** The changes behind some rows are being read: until then those stand in the first tier. */
  readingCauses: boolean;
  /** Nothing is known of the changes yet, so the rows have no groups to stand in. */
  ungrouped: boolean;
  /** Git refused the read of the commits behind the rows: they stand without their subjects. */
  causesUnread: boolean;
  areaOf: (row: RecheckRow) => string | null;
  /** What changed in the code behind a row; `null` for a row no moved code listed. */
  changesOf: (row: RecheckRow) => RowChanges | null;
  presses: DeskState['presses'];
  notices: DeskState['notices'];
  busy: DeskState['busy'];
  /** The `rowKey` of each row Git is being asked about: what is behind it is not on the page yet. */
  awaiting: ReadonlySet<string>;
  canWrite: boolean;
  /** Why Git would refuse a mark now, asked before any press: the remote's default branch is checked out, or Git cannot commit. */
  hold: RecheckGitState['hold'];
  /** Where marks go while the default branch is checked out, and the documents answered there. */
  aside: NonNullable<RecheckGitState['aside']> | null;
  /** What waits on that branch to be merged, whatever branch is checked out. */
  unmerged: RecheckBoard['aside'];
  /** The documents, by slug, with an edit Git has not committed: a mark cannot be committed beside it. */
  uncommitted: ReadonlySet<string>;
  /** The rows have stood as they are for long enough to be read. Until then `settle` and `check` do nothing. */
  steady: boolean;
  settle: (scope: string, rows: readonly RecheckRow[], place: PressPlace) => void;
  /** Writes `edits` into the row's document and marks it, in one commit. */
  correct: (row: RecheckRow, edits: readonly ProposedEdit[], place: PressPlace) => void;
  /** Takes back the press `id` names, and no other of its row or group. */
  undo: (id: string) => void;
  /** Writes the person's review of the row's document; `message` says what that changes here. */
  check: (row: RecheckRow, message?: string) => void;
  /** Takes back a review written in this run; null when the row carries none. */
  uncheckOf: (row: RecheckRow) => (() => void) | null;
  checking: boolean;
}

function newPassId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const NO_ANSWER = 'Git did not answer';

const rowsOf = ({ first, tidy }: RecheckTriage) => [first, tidy].flatMap((tier) => tier.groups.flatMap((group) => group.rows));

function useStoodStill(list: string): boolean {
  const [stood, setStood] = useState(list);
  // Rows that come where none stood replace nothing.
  if (stood === '' && list !== '') setStood(list);
  useEffect(() => (stood === list ? undefined : holdFor(() => setStood(list), STANDS_FOR_MS)), [list, stood]);
  return stood === list;
}

/** The rows the presses settled and no Undo took back, as they were listed. */
function settledRowsOf(presses: DeskState['presses']): RecheckRow[] {
  return Object.values(presses).flatMap(({ listed, rows }) => {
    const marked = new Set(rows.map((row) => row.key));
    return listed.filter((row) => marked.has(rowKey(row)));
  });
}

function without<Value>(record: Readonly<Record<string, Value>>, key: string): Record<string, Value> {
  const { [key]: _dropped, ...rest } = record;
  return rest;
}

function tell(desk: RecheckDesk, scope: string, notice: BoardNotice | null): void {
  desk.change(({ notices }) => ({ notices: notice ? { ...notices, [scope]: notice } : without(notices, scope) }));
}

const namedToGit = (rows: readonly RecheckRow[]) => rows.map((row) => ({ document: documentPath(row.docSlug!), source: row.source ?? null, path: row.path!, commit: row.commit ?? null }));

/** What `rows` stand on now, by `rowStand`; throws when Git does not say. O(rows). */
async function standingOf(bridge: SettleBridge, rows: readonly RecheckRow[]): Promise<Map<string, StandingRow>> {
  const state = await bridge.state(namedToGit(rows));
  if (!state?.standing) throw new Error(NO_ANSWER);
  const { parts, changes = [] } = state.standing;
  const byDocument = new Map(parts.map((part) => [part.document, { part, ...changesBehind(part, changes), commits: commitsBehind(part, changes) }]));
  return new Map(rows.flatMap((row) => {
    const standing = byDocument.get(documentPath(row.docSlug!));
    return standing ? [[rowStand(row), standing] as const] : [];
  }));
}

/** Each commit moves `HEAD`, which the next one names, so the presses of one folder wait for each other. */
async function run(desk: RecheckDesk, scope: string, work: () => Promise<void>): Promise<void> {
  if (desk.read().busy.has(scope)) return;
  desk.change(({ busy }) => ({ busy: new Set(busy).add(scope) }));
  try {
    await desk.inTurn(work);
  } finally {
    desk.change(({ busy }) => ({ busy: new Set([...busy].filter((other) => other !== scope)) }));
  }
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
 * per commit; the two tiers; and the presses of Still true made here, kept on the folder's desk so
 * their Undo and the progress survive a visit to a document, made before or after the commit lands.
 * `corrected`: rows a correction was sent for, listed until the person is done with it.
 * `isMeasured`: Git has answered for this folder, so a row that is not in `recheck` is not stale.
 */
export function useRecheckBoard(recheck: Recheck, reviews: ReturnType<typeof useReviewMark>, isMeasured: boolean, corrected: readonly RecheckRow[] = NO_ROWS): RecheckBoard {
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

  const [desk, { presses, notices, busy, hidden, listed: listedParts, returned }] = useRecheckDesk(rootPath ?? identity);
  useEffect(() => (returned.length === 0 ? undefined : holdFor(() => desk.change(() => ({ returned: [] })), RETURNS_WITHIN_MS)), [desk, returned]);
  // What was read here is not told again on the next visit; what comes in the meantime is.
  useEffect(() => () => desk.change(() => ({ notices: {} })), [desk]);

  const settledRows = useMemo(() => settledRowsOf(presses), [presses]);
  const listedStands = useMemo(() => new Set(recheck.groups.flatMap((group) => group.rows.map(rowStand))), [recheck]);
  const listedNow = useLatestRef(listedStands);
  useEffect(() => {
    if (!isMeasured || [...hidden].every((stand) => listedStands.has(stand))) return;
    desk.change((now) => ({ hidden: new Set([...now.hidden].filter((stand) => listedStands.has(stand))) }));
  }, [desk, hidden, isMeasured, listedStands]);
  const settledIn = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { place, rows } of Object.values(presses)) counts.set(place.groupKey, (counts.get(place.groupKey) ?? 0) + rows.length);
    return counts;
  }, [presses]);
  const triage = useMemo(() => triageRecheck(withReturned(recheck, [...returned, ...corrected]), causeMap, locale, { behind: listedParts, hidden, settledIn }), [recheck, returned, corrected, causeMap, locale, listedParts, hidden, settledIn]);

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
    state: (listed) => gitRecheckState(rootPath, listed),
    read: (path) => readTauriVaultText(rootPath, path),
    uncommitted: async (paths) => (await gitUncommittedPaths(rootPath, paths, [], null))?.changed ?? [],
    commit: (input) => ownWrite(ledger, input.documents.map((document) => document.path), () => gitRecheckCommit({ vaultPath: rootPath, ...input }), (result) => result && [...result.written, ...result.restored]),
    undo: (input) => ownWrite(ledger, input.paths, () => gitRecheckUndo({ vaultPath: rootPath, ...input }), (result) => result?.undone),
  } : null), [ledger, rootPath]);

  /** The rows Git last said nothing of; a press asks again. */
  const [unanswered, setUnanswered] = useState<ReadonlySet<string>>(new Set());
  /** The documents with an edit nobody committed; `null` until Git told. */
  const [edited, setEdited] = useState<ReadonlySet<string> | null>(null);
  const uncommitted = edited ?? NO_SLUGS;
  /** What Git said of the row last, unless its document was committed or edited since: the commits behind it are others then. */
  const standingIn = useCallback((row: RecheckRow) => {
    const standing = listedParts.get(rowStand(row));
    return standing && edited !== null && edited.has(row.docSlug ?? '') !== (standing.wasEdited ?? false) ? undefined : standing;
  }, [edited, listedParts]);
  const asked = useMemo(() => recheck.groups.flatMap((group) => group.rows).filter((row) => canMarkStillTrue(row) && standingIn(row) === undefined && !unanswered.has(rowStand(row))), [recheck, standingIn, unanswered]);
  const readingStanding = bridge !== null && asked.length > 0;
  const awaiting = useMemo(() => new Set(readingStanding ? asked.map(rowKey) : []), [asked, readingStanding]);
  /** On its way to Git. An equal list comes again while the page fills, and waits for the same answer. */
  const outstanding = useRef<{ bridge: SettleBridge; names: string; answer: ReturnType<typeof standingOf> } | null>(null);
  useEffect(() => {
    if (!bridge || asked.length === 0) return;
    let live = true;
    const names = JSON.stringify([namedToGit(asked), asked.map((row) => [rowStand(row), edited?.has(row.docSlug ?? '') ?? false])]);
    const held = outstanding.current;
    const question = held?.bridge === bridge && held.names === names ? held : { bridge, names, answer: standingOf(bridge, asked) };
    outstanding.current = question;
    const arrived = () => {
      if (outstanding.current === question) outstanding.current = null;
    };
    question.answer.then(arrived, arrived);
    const missed = (found: ReadonlyMap<string, StandingRow>) => setUnanswered((before) => new Set([...before, ...asked.map(rowStand).filter((stand) => !found.has(stand))]));
    question.answer.then((answered) => {
      if (!live) return;
      const isEdited = new Map(asked.map((row) => [rowStand(row), edited?.has(row.docSlug ?? '') ?? false]));
      const found = new Map([...answered].map(([stand, standing]) => [stand, { ...standing, wasEdited: isEdited.get(stand) }]));
      const shown = new Set([...recheck.groups.flatMap((group) => group.rows), ...settledRowsOf(desk.read().presses)].map(rowStand));
      desk.change(({ listed }) => ({ listed: new Map([...listed, ...found].filter(([stand]) => shown.has(stand))) }));
      if (found.size < asked.length) missed(found);
      if ([...found.values()].some(({ part }) => !part.isListed)) lookAtGitAgain();
    }, () => {
      if (live) missed(new Map());
    });
    return () => {
      live = false;
    };
  }, [asked, bridge, desk, edited, recheck]);

  const listsMovedCode = useMemo(() => recheck.groups.some((group) => group.rows.some((row) => movedPartOf(row) !== null)), [recheck]);
  const { notes, isRead: areNotesRead } = useStaleNotes(bridge !== null && listsMovedCode);
  const changesOf = useCallback((row: RecheckRow) => {
    const part = movedPartOf(row);
    if (!part) return null;
    const standing = standingIn(part);
    return rowChanges(part,
      { read: standing !== undefined || unanswered.has(rowStand(part)) || !canMarkStillTrue(part), list: standing?.commits ?? null },
      { read: areNotesRead, found: part.docSlug === null ? undefined : notes?.get(part.docSlug) });
  }, [areNotesRead, standingIn, notes, unanswered]);

  const look = useGitLook();
  const [hold, setHold] = useArrivalMemory<RecheckGitState['hold']>(`${rootPath ?? identity}:recheck-hold`, null);
  const [aside, setAside] = useArrivalMemory<RecheckBoard['aside']>(`${rootPath ?? identity}:recheck-aside`, null);
  const [unmerged, setUnmerged] = useArrivalMemory<RecheckBoard['aside']>(`${rootPath ?? identity}:recheck-unmerged`, null);
  // A branch switched outside Atlas is found by the next look at Git, which the window's return makes.
  useEffect(() => {
    if (!bridge || isPastLook(look)) return;
    let live = true;
    // Unanswered, the last answer stands, and a press asks Git again before it commits.
    void bridge.state().then((state) => {
      if (!live || !state) return;
      setHold(state.hold);
      setAside(state.aside ?? null);
      setUnmerged(state.aside ?? state.waiting ?? null);
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [bridge, look, setAside, setHold, setUnmerged]);
  // By its names: a running correction is told of at each step, and Git need not be asked at each.
  const markableNames = useMemo(() => [...new Set([...recheck.groups.flatMap((group) => group.rows), ...corrected].filter(canMarkStillTrue).map((row) => row.docSlug!))].sort().join('\0'), [corrected, recheck]);
  const markable = useMemo(() => (markableNames === '' ? [] : markableNames.split('\0')), [markableNames]);
  useEffect(() => {
    if (!bridge || markable.length === 0 || isPastLook(look)) return;
    let live = true;
    // Unanswered, the last answer stands, and a press asks Git again before it commits.
    bridge.uncommitted(markable.map(documentPath)).then((paths) => {
      const changed = new Set(paths);
      if (live) setEdited(new Set(markable.filter((slug) => changed.has(documentPath(slug)))));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [bridge, look, markable]);
  const doubted = useMemo(() => (isMeasured ? recheck.groups.flatMap((group) => group.rows).filter((row) => canMarkStillTrue(row) && hidden.has(rowStand(row))) : []), [hidden, isMeasured, recheck]);
  // A list that still names a settled row is older than its mark, or read on a branch without it. A
  // reading equal to the last one changes nothing here, so each look at Git asks again.
  useEffect(() => {
    if (!bridge || doubted.length === 0 || isPastLook(look)) return;
    let live = true;
    standingOf(bridge, doubted).then((found) => {
      const unmarked = new Map([...found].filter(([, { part }]) => part.isListed));
      if (!live || unmarked.size === 0) return;
      desk.change((now) => ({
        hidden: new Set([...now.hidden].filter((stand) => !unmarked.has(stand))),
        listed: new Map([...now.listed, ...unmarked]),
      }));
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [bridge, desk, doubted, look]);

  const settle = useCallback((scope: string, rows: readonly RecheckRow[], place: PressPlace, edits?: readonly ProposedEdit[]) => {
    if (!bridge || !steadyNow.current) return;
    void run(desk, scope, async () => {
      const settled = new Set(settledRowsOf(desk.read().presses).map(rowStand));
      const isSettled = (stand: string) => desk.read().hidden.has(stand) || (settled.has(stand) && !listedNow.current.has(stand));
      const pressed = rows.filter((row) => row.docSlug !== null && !isSettled(rowStand(row)));
      if (pressed.length === 0) return;
      const known = desk.read().listed;
      const unknown = pressed.filter((row) => !known.has(rowStand(row)));
      if (unknown.length > 0) {
        try {
          const found = await standingOf(bridge, unknown);
          desk.change(({ listed }) => ({ listed: new Map([...listed, ...found]) }));
          setUnanswered((before) => new Set([...before].filter((stand) => !found.has(stand))));
          for (const row of unknown) tell(desk, rowScope(row), found.has(rowStand(row)) ? { kind: 'read-now', name: row.name } : { kind: 'failed', detail: NO_ANSWER });
        } catch (error) {
          tell(desk, scope, { kind: 'failed', detail: detailOf(error) });
          return;
        }
      }
      const waiting = pressed.filter((row) => known.has(rowStand(row)));
      if (waiting.length === 0) return;
      const byKey = new Map(waiting.map((row) => [rowKey(row), row]));
      const targets = waiting.map((row) => {
        const part = known.get(rowStand(row))?.part;
        return { key: rowKey(row), docSlug: row.docSlug!, seen: part?.isListed ? part : null, ...(edits ? { edits } : {}) };
      });
      const id = newPassId();
      const outcome = await settleStillTrue(bridge, targets, id);
      const rowsBy = (keys: readonly string[]) => keys.flatMap((key) => byKey.get(key) ?? []);
      const named = (keys: readonly string[]) => rowsBy(keys).map((row) => row.name);
      if (outcome.kind === 'settled') {
        const listed = rowsBy(outcome.press.rows.map((row) => row.key));
        const press = { ...outcome.press, names: listed.map((row) => row.name), rewritten: named(outcome.rewritten), diskDiffers: named(outcome.diskDiffers), listed, scope, place, isCorrected: edits !== undefined };
        for (const row of listed) {
          forgetCorrection(rootPath, row.docSlug!);
          forgetOwnWords(rootPath, row.docSlug!);
        }
        lookAtGitAgain();
        const answered = new Set(listed.map(rowScope));
        desk.change((now) => ({
          presses: { ...now.presses, [id]: press },
          hidden: new Set([...now.hidden, ...listed.map(rowStand)]),
          returned: now.returned.filter((row) => !answered.has(rowScope(row))),
          notices: Object.fromEntries(Object.entries(now.notices).filter(([of, notice]) => !answered.has(of) && notice.kind !== 'nothing-to-undo')),
        }));
      }
      if (outcome.kind === 'settled' || outcome.kind === 'edited') {
        const unread = named(outcome.unread);
        tell(desk, scope, outcome.edited.length + unread.length > 0 ? { kind: 'edited', keys: outcome.edited, unread } : null);
        if (outcome.uncommitted.length > 0) setEdited((before) => new Set([...(before ?? []), ...rowsBy(outcome.uncommitted).map((row) => row.docSlug!)]));
        for (const kind of ['uncommitted', 'unmarkable'] as const) for (const row of rowsBy(outcome[kind])) tell(desk, rowScope(row), { kind, name: row.name });
        for (const row of rowsBy(outcome.awaitsMerge)) tell(desk, rowScope(row), { kind: 'awaits-merge', name: row.name });
        for (const row of rowsBy(outcome.moved)) tell(desk, rowScope(row), { kind: 'code-moved', name: row.name });
        if (outcome.offBranch.length > 0) tell(desk, scope, { kind: 'head-moved' });
        const fellBehind = new Set(rowsBy([...outcome.moved, ...outcome.offBranch, ...outcome.edited]).map(rowStand));
        if (fellBehind.size === 0) return;
        desk.change(({ listed }) => ({ listed: new Map([...listed].filter(([stand]) => !fellBehind.has(stand))) }));
        lookAtGitAgain();
      } else {
        if (outcome.kind === 'held') setHold({ reason: outcome.reason, detail: outcome.detail });
        tell(desk, scope, outcome);
      }
    });
  }, [bridge, desk, listedNow, rootPath, setHold, steadyNow]);

  const correct = useCallback<RecheckBoard['correct']>((row, edits, place) => settle(rowScope(row), [row], place, edits), [settle]);

  const undo = useCallback((id: string) => {
    if (!bridge) return;
    void run(desk, id, async () => {
      const press = desk.read().presses[id];
      if (!press) return;
      const outcome = await undoStillTrue(bridge, press);
      if (outcome.kind !== 'undone') {
        if (outcome.kind === 'nothing-to-undo') desk.change((now) => ({ presses: without(now.presses, id) }));
        tell(desk, id, outcome.kind === 'held' ? { ...outcome, kind: 'undo-held' } : outcome.kind === 'refused' ? { ...outcome, kind: 'undo-refused' } : outcome);
        return;
      }
      const undone = new Set(outcome.keys);
      const left = press.rows.filter((row) => !undone.has(row.key));
      const listed = press.listed.filter((row) => !undone.has(rowKey(row)));
      const names = listed.map((row) => row.name);
      const stillMarked = (name: string) => names.includes(name);
      const rest = { ...press, rows: left, listed, names, rewritten: press.rewritten.filter(stillMarked), diskDiffers: press.diskDiffers.filter(stillMarked) };
      const taken = new Set(press.listed.filter((row) => undone.has(rowKey(row))).map(rowStand));
      desk.change((now) => ({
        returned: [...now.returned.filter((row) => !undone.has(rowKey(row))), ...press.listed.filter((row) => undone.has(rowKey(row)))],
        hidden: new Set([...now.hidden].filter((stand) => !taken.has(stand))),
        presses: left.length > 0 ? { ...now.presses, [id]: rest } : without(now.presses, id),
      }));
      lookAtGitAgain();
      tell(desk, id, null);
    });
  }, [bridge, desk]);

  const docOf = useCallback((row: RecheckRow) => (row.docSlug === null ? undefined : docs.find((doc) => doc.slug === row.docSlug)), [docs]);
  const { confirm, undo: undoReview, undoable, marks } = reviews;
  const check = useCallback((row: RecheckRow, message?: string) => {
    const doc = steadyNow.current ? docOf(row) : undefined;
    if (doc) void confirm(doc, { waited: row.reason !== 'stale', message, name: row.name }).then((isMarked) => {
      if (isMarked) forgetCorrection(rootPath, doc.slug);
    });
  }, [confirm, docOf, rootPath, steadyNow]);
  const uncheckOf = useCallback((row: RecheckRow) => {
    const doc = docOf(row);
    return doc && undoable(doc) ? () => void undoReview(doc.slug) : null;
  }, [docOf, undoReview, undoable]);
  const { listed, settledAway } = useMemo(() => {
    const rows = rowsOf(triage);
    const keys = new Set(rows.map(rowKey));
    const away = new Set(settledRows.map(rowKey).filter((key) => !keys.has(key)));
    return { listed: new Set(rows.map((row) => row.docSlug)), settledAway: away.size };
  }, [settledRows, triage]);
  const reviewedAway = Object.entries(marks).filter(([slug, mark]) => mark.settled && !listed.has(slug)).length;

  const wait = useTurnWait(rootPath);
  const shownNotices = useMemo<DeskState['notices']>(() => {
    if (!wait?.waiting.includes('recheck')) return notices;
    return { ...notices, ...Object.fromEntries([...busy].map((scope) => [scope, { kind: 'waits', behind: wait.behind } as const])) };
  }, [busy, notices, wait]);

  return { triage, settled: settledAway + reviewedAway, check, uncheckOf, checking: reviews.busy, readingCauses: readingCauses || readingStanding, ungrouped: (readingCauses && causeMap.size === 0) || (readingStanding && listedParts.size + unanswered.size === 0), causesUnread, areaOf, changesOf, presses, notices: shownNotices, busy, awaiting, canWrite: bridge !== null, hold, aside, unmerged, uncommitted, steady, settle, correct, undo };
}
