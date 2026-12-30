import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CleanupItem, CleanupKept, CleanupLeft, CleanupPlan, CleanupRestored, KeptReason } from '@/shared/contract/work-status';
import { offer, press, type Became, type Offer, type Step } from '@/shared/lib/atlas-client/act';
import { cutOffActs, type CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import { call } from '@/shared/lib/atlas-client/call';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import '@/shared/lib/work-status/tauri-cleanup';

const offerRemoval = (repositoryPath: string) => offer('work_status_cleanup', { repositoryPath });
const offerPutBack = (removal: string) => offer('work_status_cleanup_put_back', { removal });
type NameOf<Asked extends (input: string) => Promise<unknown>> = Extract<Awaited<ReturnType<Asked>>, { kind: 'ok' }> extends { value: Offer<infer Name> } ? Name : never;
type Removal = NameOf<typeof offerRemoval>;
type PutBack = NameOf<typeof offerPutBack>;

export type CleanupPhase = 'idle' | 'fetching' | 'confirm' | 'removing' | 'done' | 'nothing' | 'failed';
/** `unknown`: Atlas cannot tell whether it was removed. `leftUnknown`: whether it was put back. */
export type CleanupRowStatus = 'waiting' | 'removing' | 'removed' | 'gone' | 'kept' | 'branchLeft' | 'folderLeft' | 'unknown' | 'puttingBack' | 'putBack' | 'notPutBack' | 'folderTaken' | 'folderStopped' | 'settingsStopped' | 'filesHeld' | 'stillStands' | 'leftUnknown';

export interface CleanupRow {
  item: CleanupItem;
  status: CleanupRowStatus;
  /** The code of a change that was not made. */
  code: string | null;
  startedAtMs: number | null;
  endedAtMs: number | null;
}

export interface CleanupState {
  phase: CleanupPhase;
  /** Shown in the centre; hidden while it runs, the header carries the count. */
  open: boolean;
  /** A page that shows every row by itself asked for it: only the question about a cut-off removal opens. */
  isOnPage: boolean;
  /** The repository it was asked for. */
  root: string;
  plan: CleanupPlan | null;
  rows: CleanupRow[];
  /** The disk's free bytes before the first change that was made and after the last. */
  free: { before: number; after: number } | null;
  putBack: 'none' | 'running' | 'done';
  /** Why nothing was read, removed or put back at all. */
  failure: string | null;
}

export const IDLE_CLEANUP: CleanupState = { phase: 'idle', open: false, isOnPage: false, root: '', plan: null, rows: [], free: null, putBack: 'none', failure: null };

/** Seen once the person pressed Remove on the plan: later presses remove at once, but after one that was cut off. Never a name or path. The `seen` of a build that removed merged ones alone counts as unseen. */
export const cleanupPlanSeen = definePreference<'unseen' | 'seen-with-unused'>({
  key: 'atlas.workStatus.cleanupPlanSeen',
  values: ['unseen', 'seen-with-unused'],
  fallback: 'unseen',
});

export function rowsOf(plan: CleanupPlan): CleanupRow[] {
  return plan.remove.map(item => ({ item, status: 'waiting', code: null, startedAtMs: null, endedAtMs: null }));
}

function withRow(state: CleanupState, key: string | undefined, change: Partial<CleanupRow>): CleanupState {
  return { ...state, rows: state.rows.map(row => (row.item.key === key ? { ...row, ...change } : row)) };
}

const LEFT_ROWS = { nothing: 'removed', branch: 'branchLeft', folder: 'folderLeft' } as const satisfies Record<CleanupLeft, CleanupRowStatus>;
const BACK_ROWS = {
  whole: 'putBack',
  'folder-taken': 'folderTaken',
  'folder-stopped': 'folderStopped',
  'settings-stopped': 'settingsStopped',
  'files-held': 'filesHeld',
  'still-stands': 'stillStands',
} as const satisfies Record<CleanupRestored, CleanupRowStatus>;

/** One step of the removal, applied to what the dialog shows. */
export function applyRemoval(state: CleanupState, { n, became }: Step<Removal>, nowMs: number): CleanupState {
  const key = state.rows[n]?.item.key;
  if (became === null) return withRow(state, key, { status: 'removing', startedAtMs: nowMs });
  const ends = (status: CleanupRowStatus, code: string | null = null) => withRow(state, key, { status, code, endedAtMs: nowMs });
  switch (became.kind) {
    case 'done': {
      const { left, freeBeforeBytes, freeAfterBytes } = became.did;
      const before = state.free?.before ?? freeBeforeBytes;
      const free = before === null || freeAfterBytes === null ? state.free : { before, after: freeAfterBytes };
      return { ...ends(LEFT_ROWS[left]), free };
    }
    case 'not-done':
      return became.failure.code === 'cleanup-already-gone' ? ends('gone') : ends('kept', became.failure.code);
    case 'unknown':
      return ends('unknown');
  }
}

/** One step of Put back, whose targets are `keys`. */
export function applyPutBack(state: CleanupState, keys: readonly string[], { n, became }: Step<PutBack>): CleanupState {
  const ends = (status: CleanupRowStatus, code: string | null = null) => withRow(state, keys[n], { status, code });
  if (became === null) return ends('puttingBack');
  if (became.kind === 'unknown') return ends('leftUnknown');
  if (became.kind === 'not-done') return ends('notPutBack', became.failure.code);
  return ends(BACK_ROWS[became.did]);
}

/** The answer holds every ending; a target it does not name, or all of a lost one, is unknown. */
function everyEnding<Name extends Removal | PutBack>(count: number, told: readonly Became<Name>[]): Step<Name>[] {
  return Array.from({ length: count }, (_, n) => ({ n, became: told[n] ?? { kind: 'unknown' } }));
}

/** The removal is over: a row a step already ended stays as it was told. */
export function endRemoval(state: CleanupState, told: readonly Became<Removal>[], nowMs: number): CleanupState {
  const isOpen = (n: number) => ['waiting', 'removing'].includes(state.rows[n]!.status);
  const missed = everyEnding(state.rows.length, told).filter(({ n }) => isOpen(n));
  return { ...missed.reduce((now, step) => applyRemoval(now, step, nowMs), state), phase: 'done' };
}

/** Put back is over; `ended` holds the targets whose ending a step already told. */
export function endPutBack(state: CleanupState, keys: readonly string[], told: readonly Became<PutBack>[], ended: ReadonlySet<number>): CleanupState {
  const missed = everyEnding(keys.length, told).filter(({ n }) => !ended.has(n));
  return { ...missed.reduce((now, step) => applyPutBack(now, keys, step), state), putBack: 'done' };
}

export function removedCount(state: CleanupState): number {
  return state.rows.filter(row => row.status === 'removed' || row.status === 'gone').length;
}

/** Minutes left from the rows that finished, once one has; `null` before that or when none waits. */
export function remainingMinutes(state: CleanupState): number | null {
  const ended = state.rows.filter(row => row.startedAtMs !== null && row.endedAtMs !== null);
  const left = state.rows.filter(row => row.status === 'waiting' || row.status === 'removing').length;
  if (ended.length === 0 || left === 0) return null;
  const average = ended.reduce((sum, row) => sum + (row.endedAtMs! - row.startedAtMs!), 0) / ended.length;
  return Math.max(1, Math.ceil((average * left) / 60_000));
}

export const putBackCount = (state: CleanupState): number => state.rows.filter(row => row.status === 'putBack').length;

/** Bytes the disk gained, as far as the changes told it; 0 once anything came back. */
export const freedBytes = ({ free, rows }: CleanupState): number =>
  free === null || rows.some(row => TAKES_DISK.has(row.status)) ? 0 : Math.max(0, free.after - free.before);

const CAN_COME_BACK: ReadonlySet<CleanupRowStatus> = new Set(['removed', 'branchLeft', 'folderLeft', 'unknown', 'notPutBack', 'folderTaken', 'folderStopped', 'settingsStopped', 'filesHeld', 'leftUnknown']);

/** What is not back whole can be put back again, until a later cleanup removes something. */
export const canPutBack = (state: CleanupState): boolean =>
  state.phase === 'done' && state.putBack !== 'running' && state.rows.some(row => CAN_COME_BACK.has(row.status));

/** What Put back was asked to bring back: what is back whole, and what can still come back. */
export const putBackAsked = (state: CleanupState): number => putBackCount(state) + state.rows.filter(row => CAN_COME_BACK.has(row.status)).length;

const IS_BACK: ReadonlySet<CleanupRowStatus> = new Set(['putBack', 'folderTaken', 'folderStopped', 'settingsStopped', 'filesHeld']);

/** How much of a finished cleanup stands: the title says it, and no longer what the removal left. */
export function cleanupStanding(state: CleanupState): 'removed' | 'puttingBack' | 'partlyBack' | 'back' {
  if (state.putBack === 'running') return 'puttingBack';
  if (!state.rows.some(row => IS_BACK.has(row.status))) return 'removed';
  return canPutBack(state) ? 'partlyBack' : 'back';
}

/** The disk was measured at the removal: what came back since, or may have, has taken of it again. */
const TAKES_DISK: ReadonlySet<CleanupRowStatus> = new Set([...IS_BACK, 'puttingBack', 'leftUnknown']);

export interface KeptGroup {
  /** The reason's kind, with the holding branch for `in-other`. */
  key: string;
  reason: KeptReason;
  items: CleanupKept[];
}

/** Kept items grouped by reason, in Rust's order; the paths a reason names are pooled per group. */
export function keptGroups(kept: readonly CleanupKept[]): KeptGroup[] {
  const groups = new Map<string, KeptGroup>();
  for (const item of kept) {
    const reason = item.reason;
    const key = reason.kind === 'in-other' ? `in-other:${reason.branch}` : reason.kind;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, reason, items: [item] });
      continue;
    }
    group.items.push(item);
    if ((reason.kind === 'files' || reason.kind === 'secret' || reason.kind === 'filtered' || reason.kind === 'holds-worktree') && group.reason.kind === reason.kind) {
      const paths = [...new Set([...group.reason.paths, ...reason.paths])];
      group.reason = { kind: reason.kind, paths: paths.slice(0, 3), more: group.reason.more + reason.more + Math.max(0, paths.length - 3) };
    }
  }
  return [...groups.values()];
}

let state: CleanupState = IDLE_CLEANUP;
/** The offer behind the state's plan, which Put back names too. */
let held: Offer<Removal> | null = null;
/** The result before this cleanup, which Rust holds for Put back until a later one removes something. */
let earlier: { offer: Offer<Removal>; result: CleanupState } | null = null;
/** The removals cut off before, which the open question answers for. */
let asksOf: readonly CutOffAct[] = [];
/** What stops the removal that the question is about, where a page asked for it. */
let heldSignal: AbortSignal | undefined;
const listeners = new Set<() => void>();

function set(next: CleanupState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** What the cleanup dialog shows. It lives beyond the page, so a run hidden or left keeps counting. */
export function useCleanup(): CleanupState {
  return useSyncExternalStore(subscribe, () => state, () => IDLE_CLEANUP);
}

/** Hears each change until it is let go, also where no page shows. */
export function followCleanup(listener: (now: CleanupState) => void): () => void {
  return subscribe(() => listener(state));
}

/** What a cleanup would remove, judged after a fetch; it removes nothing. */
export async function fetchCleanupPlan(repositoryPath: string): Promise<CleanupPlan | null> {
  const answer = await offerRemoval(repositoryPath);
  return answer.kind === 'ok' ? answer.value.shown : null;
}

const REMOVALS: Partial<Record<Removal, true>> = { work_status_cleanup: true };

/** The removals that Atlas closed on, in any repository. */
async function cutOffRemovals(repositoryPath: string): Promise<CutOffAct[] | 'unread'> {
  const answer = await call('acts_cut_off', { codeFolder: repositoryPath });
  if (answer.kind === 'failed') return 'unread';
  return answer.value.filter(({ act, isOfANewerAtlas }) => Object.hasOwn(REMOVALS, act) && !isOfANewerAtlas);
}

const mayBeHere = ({ inCodeFolder }: CutOffAct) => inCodeFolder !== false;

/** Of another folder by its line, which a repository that was moved reads too: then its branch is here. */
function asksAgain(cutOff: CutOffAct[] | 'unread', plan: CleanupPlan): boolean {
  if (cutOff === 'unread') return true;
  const branches = new Set([...plan.remove, ...plan.kept.map(({ item }) => item)].map(({ branch }) => branch));
  return cutOff.some(row => mayBeHere(row) || (row.on !== null && branches.has(row.on)));
}

/** Whether a removal of this repository was cut off, or may have been, so that a branch may stand without its folder. */
export function useCutOffRemoval(repositoryPath: string, enabled: boolean): boolean {
  const [cutOffIn, setCutOffIn] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let isCurrent = true;
    void cutOffRemovals(repositoryPath).then((found) => {
      if (isCurrent && (found === 'unread' || found.some(mayBeHere))) setCutOffIn(repositoryPath);
    });
    return () => {
      isCurrent = false;
    };
  }, [repositoryPath, enabled]);
  return cutOffIn === repositoryPath;
}

const STOPPED = 'cleanup-stopped';
/** Whether the removal took up what `cutOff` left: a stop leaves it, and the question with it. */
function tookUp({ rows }: CleanupState, { on }: CutOffAct): boolean {
  const its = rows.filter(({ item }) => item.branch === on);
  return (its.length > 0 ? its : rows).every(({ code }) => code !== STOPPED);
}

async function startRun(offered: Offer<Removal>, answersFor: readonly CutOffAct[] = [], signal?: AbortSignal): Promise<void> {
  const { stopId } = offered.shown;
  const stop = () => { if (stopId !== null) void call('work_status_cleanup_stop', { stopId }); };
  signal?.addEventListener('abort', stop, { once: true });
  set({ ...state, phase: 'removing', open: !state.isOnPage, plan: offered.shown, rows: rowsOf(offered.shown) });
  const answer = await press(offered, step => set(applyRemoval(state, step, Date.now())));
  signal?.removeEventListener('abort', stop);
  if (answer.kind === 'failed') {
    set({ ...state, phase: 'failed', failure: answer.failure.code });
    return;
  }
  const ended = endRemoval(state, answer.kind === 'ok' ? answer.value : [], Date.now());
  if (canPutBack(ended)) earlier = null;
  // The question named what was left of them, and its Remove was carried out.
  for (const row of answersFor.filter((each) => tookUp(ended, each))) cutOffActs.dismiss(row).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
  set(ended);
}

/**
 * The header's press. A run in progress reopens its dialog, and so does a result nobody closed;
 * otherwise Rust fetches and plans, and the plan shows first on this Mac's first press and after a
 * removal that was cut off, when nobody knows what still stands.
 */
export async function pressCleanup(repositoryPath: string): Promise<void> {
  if (isCleanupBusy(state) || (state.phase === 'done' && state.root === repositoryPath)) {
    set({ ...state, open: true });
    return;
  }
  const offered = await offerFor(repositoryPath, { open: true });
  if (offered === null) return;
  if (cleanupPlanSeen.read() === 'unseen' || offered.asksAgain) question(offered);
  else await startRun(offered.offer);
}

interface OfferedRemoval {
  offer: Offer<Removal>;
  cutOff: CutOffAct[] | 'unread';
  /** A removal of this repository was cut off, or may have been. */
  asksAgain: boolean;
}

/** Has Rust fetch and plan; `null` where nothing is offered, and the state says why. */
async function offerFor(repositoryPath: string, from: Partial<Pick<CleanupState, 'open' | 'isOnPage'>>): Promise<OfferedRemoval | null> {
  if (held && canPutBack(state)) earlier = { offer: held, result: state };
  held = null;
  asksOf = [];
  heldSignal = undefined;
  set({ ...IDLE_CLEANUP, ...from, phase: 'fetching', root: repositoryPath });
  const [answer, cutOff] = await Promise.all([offerRemoval(repositoryPath), cutOffRemovals(repositoryPath)]);
  if (answer.kind === 'failed') {
    set({ ...state, phase: 'failed', failure: answer.failure.code });
    return null;
  }
  held = answer.value;
  const plan = answer.value.shown;
  if (plan.remove.length === 0) {
    set({ ...state, phase: 'nothing', plan, rows: [] });
    return null;
  }
  return { offer: answer.value, cutOff, asksAgain: asksAgain(cutOff, plan) };
}

function question({ offer: { shown }, cutOff }: OfferedRemoval) {
  asksOf = cutOff === 'unread' ? [] : cutOff;
  set({ ...state, phase: 'confirm', open: true, plan: shown, rows: rowsOf(shown) });
}

/** The removal is over, or the person let the question go. */
const removalOver = (): Promise<void> => new Promise((resolve) => {
  const look = () => {
    if (!['done', 'failed', 'nothing', 'idle'].includes(state.phase)) return;
    leave();
    resolve();
  };
  const leave = subscribe(look);
  look();
});

/**
 * Removes what is merged for a page that showed each in `shown`, by its key with whether it had a worktree, and
 * whose press is the yes. An offer is pressed whole, so `foundMore`, where the fetch found one the page did not show
 * or not so, removes nothing. `left`: the question about a cut-off removal was let go, or another cleanup goes on.
 * `signal` ends it after the folder that goes then; `stopped`: before the first.
 */
export async function removeShown(repositoryPath: string, shown: ReadonlyMap<string, boolean>, signal: AbortSignal): Promise<{ came: 'over'; free: CleanupState['free'] } | { came: 'foundMore' | 'left' | 'stopped' }> {
  if (isCleanupBusy(state)) return { came: 'left' };
  const over = () => {
    const { free } = state;
    // Whoever follows was told how this one ended; what can still come back is the one before it.
    if (earlier) closeCleanupDialog();
    return { came: 'over' as const, free };
  };
  const offered = await offerFor(repositoryPath, { isOnPage: true });
  if (offered === null) return over();
  if (signal.aborted) {
    closeCleanupDialog();
    return { came: 'stopped' };
  }
  if (offered.offer.shown.remove.some(({ key, worktree }) => shown.get(key) !== (worktree !== null))) {
    closeCleanupDialog();
    return { came: 'foundMore' };
  }
  if (!offered.asksAgain) {
    await startRun(offered.offer, [], signal);
    return over();
  }
  question(offered);
  heldSignal = signal;
  const letGo = () => { if (state.phase === 'confirm') closeCleanupDialog(); };
  signal.addEventListener('abort', letGo, { once: true });
  await removalOver();
  signal.removeEventListener('abort', letGo);
  // A question let go leaves none that a page asked for.
  if (state.isOnPage) return over();
  return { came: signal.aborted ? 'stopped' : 'left' };
}

export function confirmCleanup() {
  if (state.phase !== 'confirm' || !held) return;
  cleanupPlanSeen.write('seen-with-unused');
  void startRun(held, asksOf.filter(({ inCodeFolder }) => inCodeFolder === true), heldSignal);
}

export function hideCleanup() {
  set({ ...state, open: false });
}

export async function putBackRemoved(): Promise<void> {
  if (!canPutBack(state) || !held) return;
  set({ ...state, putBack: 'running', failure: null });
  const answer = await offerPutBack(held.id);
  if (answer.kind === 'failed') {
    set({ ...state, putBack: 'done', failure: answer.failure.code });
    return;
  }
  const { keys } = answer.value.shown;
  const ended = new Set<number>();
  const pressed = await press(answer.value, step => {
    if (step.became) ended.add(step.n);
    set(applyPutBack(state, keys, step));
  });
  if (pressed.kind === 'failed') set({ ...state, putBack: 'done', failure: pressed.failure.code });
  else set(endPutBack(state, keys, pressed.kind === 'ok' ? pressed.value : [], ended));
}

/** Cancel or Close: the plan or the result is let go, and its Put back with it. One that removed nothing leaves the result before it. */
export function closeCleanupDialog() {
  const before = earlier;
  earlier = null;
  held = before?.offer ?? null;
  set(before ? { ...before.result, open: false, isOnPage: false, putBack: 'none', failure: null } : IDLE_CLEANUP);
}

/** A run still working, for the header while the dialog is hidden. */
export function isCleanupBusy(current: CleanupState): boolean {
  return current.phase === 'fetching' || current.phase === 'removing' || current.putBack === 'running';
}
