import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { askForConversation, sameDoor } from '@/shared/lib/agent-chat/open-where-waiting';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { FixRecord, PlaceId, WorkaroundShape } from '@/shared/lib/workarounds';

import { createFixDeletions, type FixDeletionsShown } from './fix-deletions';
import { createFixRunsStore, type FixConversation, type FixRun, type FixStage, type FixTurnEnd } from './fix-runs';

const fixesChanged = new Set<() => void>();
const worktreesGone = new Set<() => void>();
const onFixesChanged = () => fixesChanged.forEach((listener) => listener());

const fixDeletions = createFixDeletions({
  onGone: (fixId) => {
    fixRuns.forget(fixId);
    worktreesGone.forEach((listener) => listener());
  },
  onLookAgain: onFixesChanged,
});

/** The one store for the app session, so a fix's run outlives the map screen that started it. */
const fixRuns = createFixRunsStore({ onFixesChanged, deletions: fixDeletions });

/** What the lens shows of a run: `FixRunView` of `widgets/workarounds-lens`. */
export interface FixRunShown {
  placeId: PlaceId;
  shape: WorkaroundShape;
  phase: FixRun['phase'];
  agent: string;
  branch: string;
  minutes: number;
  check?: string;
  leftOut?: FixRun['leftOut'];
  reason?: string;
  verdict?: FixRun['verdict'];
  /** The fixing conversation can be opened: this app session holds one. */
  hasConversation: boolean;
}

/** The presses the lens hands to the fix loop. */
export interface WorkaroundsFixLoop {
  runs: readonly FixRunShown[];
  start: (vaultRoot: string, placeId: PlaceId, shape: WorkaroundShape) => void;
  sendBack: (fixId: string, sentence: string) => void;
  stop: (fixId: string) => void;
  checkAgain: (fixId: string) => void;
  show: (fixId: string) => void;
  /** What the deletion of each fix came to, by its id. */
  deletions: FixDeletionsShown;
  /** Asks before it deletes: the question names what is lost. */
  onAskToDelete: (fixId: string) => void;
  onDelete: (fixId: string) => void;
  onKeep: (fixId: string) => void;
}

const MINUTE_MS = 60_000;

/**
 * The fix loop for the open folder: a press makes the worktree (Rust), the dock runs the fixing
 * conversation there with Atlas's brief, its end starts a fresh checking conversation on the base,
 * and Rust judges the line it reports. `agent` names the in-app agent the dock runs;
 * `onFixesChanged` reads Git's list of fixes again.
 */
export function useWorkaroundsFixLoop({
  vaultRoot,
  agent,
  fixes,
  onFixesChanged,
  onWorktreeGone,
}: {
  vaultRoot: string | null;
  agent: string | null;
  fixes: readonly FixRecord[];
  onFixesChanged: () => void;
  onWorktreeGone: () => void;
}): WorkaroundsFixLoop {
  const state = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  const deletions = useSyncExternalStore(fixDeletions.subscribe, fixDeletions.read, fixDeletions.read);
  const working = state.runs.some((run) => run.phase === 'working');
  const nowMs = useVisibleClock(working ? MINUTE_MS : 60 * MINUTE_MS);
  const changed = useLatestRef(onFixesChanged);
  const gone = useLatestRef(onWorktreeGone);
  useEffect(() => {
    const listener = () => changed.current();
    const onGone = () => gone.current();
    fixesChanged.add(listener);
    worktreesGone.add(onGone);
    return () => {
      fixesChanged.delete(listener);
      worktreesGone.delete(onGone);
    };
  }, [changed, gone]);

  const runs = useMemo(
    () =>
      state.runs.map(({ conversations, startedAt, ...run }) => ({
        ...run,
        hasConversation: conversations.fixing !== undefined,
        minutes: Math.max(0, Math.floor((nowMs - startedAt) / MINUTE_MS)),
      })),
    [state.runs, nowMs],
  );

  const listed = (fixId: string) => {
    const fix = fixes.find((record) => record.fixId === fixId);
    return fix && agent && vaultRoot ? { placeId: fix.placeId, shape: fix.shape, worktree: fix.worktree, agent, vaultRoot } : undefined;
  };

  return {
    runs,
    start: (vaultRoot, placeId, shape) => {
      if (agent) void fixRuns.start(vaultRoot, placeId, shape, agent);
    },
    sendBack: (fixId, sentence) => fixRuns.sendBack(fixId, sentence, listed(fixId)),
    stop: fixRuns.stop,
    checkAgain: (fixId) => fixRuns.checkAgain(fixId, listed(fixId)),
    show: fixRuns.show,
    deletions,
    onAskToDelete: (fixId) => void fixDeletions.ask(fixId),
    onDelete: (fixId) => void fixDeletions.confirm(fixId),
    onKeep: fixDeletions.dismiss,
  };
}

/** A fix conversation a map draws, and what that tells the loop about it. */
export interface DrawnFixConversation {
  conversation: FixConversation;
  branch: string;
  onTurnStarted: () => null;
  onTurnEnded: (end: FixTurnEnd) => void;
  onTurnStopChange: (stop: (() => void) | null) => void;
  onRequestSent: (nonce: number) => void;
}

/** Handlers stay the same per conversation, since a parked panel keeps the ones it last had. */
const handlersOf = new Map<string, Omit<DrawnFixConversation, 'conversation' | 'branch'>>();
function handlers(key: string) {
  let held = handlersOf.get(key);
  if (!held) {
    held = {
      onTurnStarted: () => {
        fixRuns.turnStarted(key);
        return null;
      },
      onTurnEnded: (end) => fixRuns.turnEnded(key, end),
      onTurnStopChange: (stop) => fixRuns.stopChanged(key, stop),
      onRequestSent: (nonce) => fixRuns.requestSent(key, nonce),
    };
    handlersOf.set(key, held);
  }
  return held;
}

/** Before the map's dock opens to the conversation `key`: a fix's own takes it, and any other takes it from a fix. */
export function seatConversation(key: string): void {
  const run = fixRuns.read().runs.find(({ conversations }) => Object.values(conversations).some((held) => held.key === key));
  if (run) fixRuns.show(run.branch);
  else fixRuns.hide();
}

function drawn(run: FixRun, stage: FixStage): DrawnFixConversation | null {
  const conversation = run.conversations[stage];
  return conversation ? { conversation, branch: run.branch, ...handlers(conversation.key) } : null;
}

/**
 * Before `door` opens to a request: the map's dock seats the fix `fixId`, or with null no fix, so it
 * shows the conversation that asks and never another one's card. False when that fix is gone.
 */
export function seatAsker(door: AppAddress, fixId: string | null): boolean {
  askForConversation(door);
  if (!sameDoor(door, DESTINATION_ADDRESS.map)) return true;
  if (fixId === null) {
    fixRuns.hide();
    return true;
  }
  fixRuns.show(fixId);
  return fixRuns.read().shown?.fixId === fixId;
}

/**
 * The fix conversation the agent dock seats, with its way out. It stays through its turn's end, the
 * check and the result: only a press takes it away, or the fix's own end.
 */
export function useShownFixConversation(): (DrawnFixConversation & { hide: () => void }) | null {
  const state = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  useEffect(() => fixRuns.mapLeft, []);
  const seated = seatedFix(state);
  return seated && { ...seated, hide: fixRuns.hide };
}

function seatedFix({ runs, shown }: ReturnType<typeof fixRuns.read>): DrawnFixConversation | null {
  const run = shown ? runs.find((candidate) => candidate.branch === shown.fixId) : undefined;
  return shown && run && run.phase !== 'startFailed' ? drawn(run, shown.stage) : null;
}

/** Leaves the map's dock to the map's own talk; the fix goes on. */
export const hideSeatedFix = (): void => fixRuns.hide();

/** Whether the map's dock seats a fix's conversation, so the map's own talk is not the one drawn there. */
export const useIsFixSeated = (): boolean => useSyncExternalStore(fixRuns.subscribe, () => seatedFix(fixRuns.read()) !== null, () => false);

/**
 * The checks under way, which the map runs out of sight while its dock shows something else. One being
 * readied is not among them: to draw the check before it starts an agent in a worktree that is gone.
 */
export function useFixChecksUnderWay(): readonly DrawnFixConversation[] {
  const { runs } = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  return useMemo(() => runs.flatMap((run) => (run.phase === 'checking' && !run.conversations.checking?.isOver ? (drawn(run, 'checking') ?? []) : [])), [runs]);
}

/**
 * Opens the map's dock once for each press that asks for a fix's conversation, also for one pressed
 * before the map was left. `openDock` is null while the map has no agent to show it with.
 */
export function useDockForFix(openDock: (() => void) | null): void {
  const { opensDock } = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  useEffect(() => {
    if (!opensDock || !openDock) return;
    openDock();
    fixRuns.dockOpened();
  }, [opensDock, openDock]);
}

/** A request pressed for the map's own conversation, by its nonce, takes the dock from a fix. */
export function useMapRequestTakesDock(nonce: number | null): void {
  useEffect(() => {
    if (nonce !== null) fixRuns.hide();
  }, [nonce]);
}
