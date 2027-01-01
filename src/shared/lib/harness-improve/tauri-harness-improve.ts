import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { codedFailure } from '@/shared/lib/failures/failure-code';

/**
 * The installed app's Harness Improve (`src-tauri/crates/agent-harness/src/harness_improve/contract.rs`): every type
 * mirrors a Rust payload field for field. The web has none: each command throws
 * `harness-bridge-unavailable`, and `subscribeHarnessImproveChanged` never fires. In the app a
 * command may also reject with Rust's error: a `HarnessImproveWriteError` from Keep and Undo, a
 * `HarnessImproveReason` from Delete, or a coded string when the repository is not granted.
 */

export const HARNESS_IMPROVE_KINDS = [
  'longSession',
  'bigOutput',
  'repeatCommand',
  'wideSubagent',
  'longCall',
  'waitTurns',
  'overlap',
] as const;
export type HarnessImproveKind = (typeof HARNESS_IMPROVE_KINDS)[number];

/** One to one with `reason.*`. */
export type HarnessImproveReason = 'notFound' | 'denied' | 'notRegular' | 'unreadable';

export const HARNESS_IMPROVE_WRITE_ERRORS = [
  'changedSince',
  'noMemoryFolder',
  'memoryFolderFound',
  'writeFailed',
  'undoChanged',
  'noteEdited',
  'managed',
  'held',
] as const;
/** Why Keep or Undo left the files as they were; `managed` and `held` refuse before any write. */
export type HarnessImproveWriteError = (typeof HARNESS_IMPROVE_WRITE_ERRORS)[number];

export type HarnessImproveRetention = 'd30' | 'd120' | 'd365' | 'off';
/** How often a check may start; `h6` unless the person picks another in Improve's check popover. */
export type HarnessImproveCheckInterval = 'h1' | 'h3' | 'h6' | 'h9' | 'h12' | 'h24';
export const HARNESS_IMPROVE_CHECK_INTERVALS: readonly HarnessImproveCheckInterval[] = ['h1', 'h3', 'h6', 'h9', 'h12', 'h24'];

export type HarnessImproveVerdict = 'helped' | 'same' | 'worse' | 'noSpread' | 'notEnough';

/** One to one with `status.*`; `unsupported` is Windows. */
export type HarnessImproveStatus =
  | 'never'
  | 'checked'
  | 'checking'
  | 'paused'
  | 'due'
  | 'off'
  | 'nothing'
  | 'unsupported';

export type HarnessImproveDismissMode = 'notNow' | 'never';

/** Why checks are off when the person did not turn them off, one to one with `status.off*`. */
export type HarnessImproveOffReason = 'newerSettings' | 'newerHistory' | 'consentNotSaved' | 'damagedSettings' | 'unreadSettings';

export interface HarnessImproveCheckStatus {
  kind: HarnessImproveStatus;
  done: number;
  total: number;
  checkedAtMs: number | null;
  offReason?: HarnessImproveOffReason;
}

/** Tokens or minutes, never both; both null reads `proposal.costNone`. `share` is a fraction. */
export interface HarnessImproveCost {
  tokens: number | null;
  minutes: number | null;
  share: number;
}

/** The raw arguments of `kinds.<kind>.problem`; a kind fills only those its sentence names. */
export interface HarnessImproveProblemArgs {
  count: number | null;
  total: number | null;
  sessions: number | null;
  messages: number | null;
  calls: number | null;
  contextTokens: number | null;
  sizeChars: number | null;
  tool: string | null;
  minutes: number | null;
  longestMinutes: number | null;
  /** Waiting turns in all and in the session with the most; absent for the other kinds. */
  turns?: number | null;
  largest?: number | null;
  /** The most long commands running at one instant in the last 7 days; overlap only. */
  peak?: number | null;
  /** What the kind's largest figure may reach, in that figure's unit; absent where no one figure decides. */
  limit?: number | null;
}

export interface HarnessImproveEvidence {
  session8: string;
  atMs: number;
  agent: string | null;
  figure: number;
  /** Long commands running at once at this one's busiest instant; overlap only. */
  atOnce?: number | null;
}

export interface HarnessImproveLearning {
  count: number;
  total: number;
  afterAtMs: number;
}

export interface HarnessImproveProposal {
  kind: HarnessImproveKind;
  netShare: number;
  cost: HarnessImproveCost;
  problem: HarnessImproveProblemArgs;
  evidence: HarnessImproveEvidence[];
  learning: HarnessImproveLearning | null;
  /** Where the kind's trigger window ends: the check that first raised it. */
  triggerAtMs: number;
  file: string;
  bytesAdded: number;
}

export type HarnessImproveNotice =
  | { kind: 'slowHook'; hook: string; averageMs: number; runs: number; share: number }
  | { kind: 'overLimit'; lineLimit: number; byteLimit: number; line: number };

export interface HarnessImproveWeekCell {
  weekAtMs: number;
  value: number | null;
}

export interface HarnessImproveTick {
  atMs: number;
  kind: HarnessImproveKind;
}

export interface HarnessImproveWeeklyRow {
  kind: HarnessImproveKind;
  startingPoint: number | null;
  weeks: HarnessImproveWeekCell[];
  ticks: HarnessImproveTick[];
}

export interface HarnessImproveWeekly {
  rows: HarnessImproveWeeklyRow[];
  /** Sessions in the starting point's week, a subagent run as its session; null before any check. */
  startingSessions: number | null;
  /** Sessions in each week cell's 7 days, in `rows[*].weeks` order. */
  weekSessions: number[];
  /** This week has fewer sessions than a judgment needs, so its figures are too early to read. */
  thisWeekEarly: boolean;
}

/** `low` and `high` are null when no band could be drawn; `sessions` is the after-window count. */
export interface HarnessImproveJudgment {
  kind: HarnessImproveVerdict;
  low: number | null;
  high: number | null;
  sessions: number;
}

export interface HarnessImproveKeptRow {
  keepId: string;
  atMs: number;
  kind: HarnessImproveKind;
  file: string;
  before: number | null;
  beforeSessions: number;
  after: number | null;
  /** After-sessions so far, of 15; null once judged. */
  watching: number | null;
  verdict: HarnessImproveJudgment | null;
  edited: boolean;
  /** Bytes the Keep's index line adds at every session start; 0 from a store before it was kept. */
  bytesAdded: number;
}

/** What a share is a fraction of: the week's context tokens or its turn time. */
export type HarnessImproveMeasureUnit = 'tokens' | 'minutes';

/** One kind's share of the last 7 days, raised or not. */
export interface HarnessImproveMeasured {
  kind: HarnessImproveKind;
  share: number;
  unit: HarnessImproveMeasureUnit;
}

export interface HarnessImproveSessionStartLoad {
  indexBytes: number;
  indexLines: number;
  instructionBytes: number;
  codexBytes: number | null;
}

export interface HarnessImproveDismissed {
  kind: HarnessImproveKind;
  mode: HarnessImproveDismissMode;
  atMs: number;
  bar: number | null;
}

export interface HarnessImproveReadSummary {
  sessions: number;
  subagents: number;
  /** Main sessions the last check left unread because they were still being written. */
  waitingSessions: number;
  /** Subagent runs the last check left unread because they were still being written. */
  waitingSubagents: number;
  fromAtMs: number | null;
  toAtMs: number | null;
  folders: string[];
  notes: number;
  memoryPath: string | null;
  enabled: boolean;
  retention: HarnessImproveRetention;
  interval: HarnessImproveCheckInterval;
  dismissed: HarnessImproveDismissed[];
  /** Long commands past the newest 200 a session keeps, so never compared for overlap. */
  skippedLongCommands: number;
}

/** Why no memory folder is chosen although there is one, one to one with `folders.*`; nothing is written until the person picks. */
export type HarnessImproveFolderQuestion = 'several' | 'chosenNotFound' | 'othersUnread';

export interface HarnessImproveMemoryFolder {
  id: string;
  path: string;
  notes: number;
  changedAtMs: number | null;
  chosen: boolean;
}

export interface HarnessImproveState {
  status: HarnessImproveCheckStatus;
  noticeShown: boolean;
  managed: boolean;
  proposals: HarnessImproveProposal[];
  moreCount: number;
  badgeCount: number;
  notices: HarnessImproveNotice[];
  weekly: HarnessImproveWeekly;
  kept: HarnessImproveKeptRow[];
  loadedBytes: number;
  load: HarnessImproveSessionStartLoad;
  read: HarnessImproveReadSummary;
  memoryFolders: HarnessImproveMemoryFolder[];
  folderQuestion: HarnessImproveFolderQuestion | null;
  partial: HarnessImproveReason[];
  /** Every kind's share from the last check; absent before one and in state stored before it was kept. */
  measured?: HarnessImproveMeasured[];
}

/**
 * Each kind's measured share by kind, or null when the state carries none. An unknown kind or a
 * share that is not a finite number from 0 up is left out rather than drawn.
 */
export function harnessImproveMeasured(state: HarnessImproveState): ReadonlyMap<HarnessImproveKind, HarnessImproveMeasured> | null {
  const entries = (state.measured ?? []).filter(
    (entry) =>
      (HARNESS_IMPROVE_KINDS as readonly string[]).includes(entry.kind) &&
      Number.isFinite(entry.share) &&
      entry.share >= 0 &&
      (entry.unit === 'tokens' || entry.unit === 'minutes'),
  );
  return entries.length === 0 ? null : new Map(entries.map((entry) => [entry.kind, entry]));
}

export interface HarnessImproveSettings {
  enabled: boolean;
  retention: HarnessImproveRetention;
  interval: HarnessImproveCheckInterval;
  totalBytes: number;
  repoCount: number;
  claudeCleanupDays: number | null;
}

export interface HarnessImproveChangedEvent {
  repoKey: string;
}

export const HARNESS_IMPROVE_CHANGED_EVENT = 'harness-improve-changed';

/** False on the web, where every command throws and no event fires. */
export function harnessImproveAvailable(): boolean {
  return isTauri();
}

function requireBridge(): void {
  if (!isTauri()) throw codedFailure('harness-bridge-unavailable');
}

/** Keep's and Undo's refusal, or null for any other failure. */
export function harnessImproveWriteError(error: unknown): HarnessImproveWriteError | null {
  return HARNESS_IMPROVE_WRITE_ERRORS.find((code) => code === error) ?? null;
}

export async function readHarnessImproveState(repoRoot: string): Promise<HarnessImproveState> {
  requireBridge();
  return invoke<HarnessImproveState>('harness_improve_state', { repoRoot });
}

/** The first-check notice rendered once; no check of the repository starts before this. */
export async function markHarnessImproveNoticeShown(repoRoot: string): Promise<void> {
  requireBridge();
  await invoke('harness_improve_notice_shown', { repoRoot });
}

export async function checkHarnessImproveNow(repoRoot: string): Promise<void> {
  requireBridge();
  await invoke('harness_improve_check_now', { repoRoot });
}

/** `locale` picks the catalogue the note is built from in Rust; the page sends no text. */
export async function keepHarnessImprove(
  repoRoot: string,
  kind: HarnessImproveKind,
  locale: string,
): Promise<HarnessImproveKeptRow> {
  requireBridge();
  return invoke<HarnessImproveKeptRow>('harness_improve_keep', { repoRoot, kind, locale });
}

export async function undoHarnessImprove(repoRoot: string, keepId: string): Promise<void> {
  requireBridge();
  await invoke('harness_improve_undo', { repoRoot, keepId });
}

export async function dismissHarnessImprove(
  repoRoot: string,
  kind: HarnessImproveKind,
  mode: HarnessImproveDismissMode,
): Promise<void> {
  requireBridge();
  await invoke('harness_improve_dismiss', { repoRoot, kind, mode });
}

export async function restoreHarnessImprove(repoRoot: string, kind: HarnessImproveKind): Promise<void> {
  requireBridge();
  await invoke('harness_improve_restore', { repoRoot, kind });
}

export async function chooseHarnessImproveMemoryFolder(repoRoot: string, folderId: string): Promise<void> {
  requireBridge();
  await invoke('harness_improve_choose_memory_folder', { repoRoot, folderId });
}

export async function readHarnessImproveSettings(): Promise<HarnessImproveSettings> {
  requireBridge();
  return invoke<HarnessImproveSettings>('harness_improve_settings');
}

export async function setHarnessImproveEnabled(enabled: boolean): Promise<void> {
  requireBridge();
  await invoke('harness_improve_set_enabled', { enabled });
}

export async function setHarnessImproveInterval(interval: HarnessImproveCheckInterval): Promise<void> {
  requireBridge();
  await invoke('harness_improve_set_interval', { interval });
}

export async function setHarnessImproveRetention(retention: HarnessImproveRetention): Promise<void> {
  requireBridge();
  await invoke('harness_improve_set_retention', { retention });
}

/** Removes the stored rows and Keep history; rejects with a `HarnessImproveReason`. */
export async function deleteHarnessImproveHistory(): Promise<void> {
  requireBridge();
  await invoke('harness_improve_delete_history');
}

/**
 * A re-read signal only, never a notification. Returns the unsubscribe; on the web nothing fires.
 */
export function subscribeHarnessImproveChanged(
  listener: (event: HarnessImproveChangedEvent) => void,
): () => void {
  if (!isTauri()) return () => undefined;
  let unsubscribed = false;
  let unlisten: (() => void) | null = null;
  // A refused listen leaves the screen at its last read; nothing waits on it, so it reaches the app log.
  void listen<HarnessImproveChangedEvent>(HARNESS_IMPROVE_CHANGED_EVENT, (event) => {
    if (!unsubscribed) listener(event.payload);
  })
    .then((stop) => {
      if (unsubscribed) stop();
      else unlisten = stop;
    });
  return () => {
    unsubscribed = true;
    unlisten?.();
    unlisten = null;
  };
}
