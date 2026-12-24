import { useEffect, useMemo, useSyncExternalStore } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { sameDoor } from '@/shared/lib/agent-chat/open-where-waiting';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { FixRecord, PlaceId, WorkaroundShape } from '@/shared/lib/workarounds';

import { createFixRunsStore, type FixConversation, type FixRun, type FixStage, type FixTurnEnd } from './fix-runs';

const fixesChanged = new Set<() => void>();

/** The one store for the app session, so a fix's run outlives the map screen that started it. */
const fixRuns = createFixRunsStore({ onFixesChanged: () => fixesChanged.forEach((listener) => listener()) });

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
}

/** The presses the lens hands to the fix loop. */
export interface WorkaroundsFixLoop {
  runs: readonly FixRunShown[];
  start: (vaultRoot: string, placeId: PlaceId, shape: WorkaroundShape) => void;
  sendBack: (fixId: string, sentence: string) => void;
  stop: (fixId: string) => void;
  checkAgain: (fixId: string) => void;
  show: (fixId: string) => void;
  forget: (fixId: string) => void;
}

const MINUTE_MS = 60_000;

/**
 * The fix loop for the open folder: a press makes the worktree (Rust), the dock runs the fixing
 * conversation there with Atlas's brief, its end starts a fresh checking conversation on the base,
 * and Rust judges the line it reports. `agent` names the in-app agent the dock runs;
 * `onFixesChanged` reads Git's list of fixes again.
 */
export function useWorkaroundsFixLoop({
  agent,
  fixes,
  onFixesChanged,
}: {
  agent: string | null;
  fixes: readonly FixRecord[];
  onFixesChanged: () => void;
}): WorkaroundsFixLoop {
  const state = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  const working = state.runs.some((run) => run.phase === 'working');
  const nowMs = useVisibleClock(working ? MINUTE_MS : 60 * MINUTE_MS);
  const changed = useLatestRef(onFixesChanged);
  useEffect(() => {
    const listener = () => changed.current();
    fixesChanged.add(listener);
    return () => {
      fixesChanged.delete(listener);
    };
  }, [changed]);

  const runs = useMemo(
    () =>
      state.runs.map(({ conversations: _conversations, startedAt, ...run }) => ({
        ...run,
        minutes: Math.max(0, Math.floor((nowMs - startedAt) / MINUTE_MS)),
      })),
    [state.runs, nowMs],
  );

  return {
    runs,
    start: (vaultRoot, placeId, shape) => {
      if (agent) void fixRuns.start(vaultRoot, placeId, shape, agent);
    },
    sendBack: fixRuns.sendBack,
    stop: fixRuns.stop,
    checkAgain: (fixId) => {
      const fix = fixes.find((record) => record.fixId === fixId);
      fixRuns.checkAgain(fixId, fix && agent ? { placeId: fix.placeId, shape: fix.shape, agent } : undefined);
    },
    show: fixRuns.show,
    forget: fixRuns.forget,
  };
}

/** The fix conversation the agent dock seats, and what the dock tells the loop about it. */
export interface ShownFixConversation {
  conversation: FixConversation;
  branch: string;
  onTurnEnded: (end: FixTurnEnd) => void;
  onTurnStopChange: (stop: (() => void) | null) => void;
  onRequestSent: (nonce: number) => void;
  hide: () => void;
}

/** Handlers stay the same per conversation, since a parked panel keeps the ones it last had. */
const handlersOf = new Map<string, Pick<ShownFixConversation, 'onTurnEnded' | 'onTurnStopChange' | 'onRequestSent'>>();
function handlers(fixId: string, stage: FixStage) {
  const key = `${stage}:${fixId}`;
  let held = handlersOf.get(key);
  if (!held) {
    held = {
      onTurnEnded: (end) => fixRuns.turnEnded(fixId, stage, end),
      onTurnStopChange: (stop) => fixRuns.stopChanged(fixId, stage, stop),
      onRequestSent: (nonce) => fixRuns.requestSent(fixId, stage, nonce),
    };
    handlersOf.set(key, held);
  }
  return held;
}

/**
 * Before `door` opens to a request: the map's dock seats the fix `fixId`, or with null no fix, so it
 * shows the conversation that asks and never another one's card. False when that fix is gone.
 */
export function seatAsker(door: AppAddress, fixId: string | null): boolean {
  if (!sameDoor(door, DESTINATION_ADDRESS.map)) return true;
  if (fixId === null) {
    fixRuns.hide();
    return true;
  }
  fixRuns.show(fixId);
  return fixRuns.read().shown?.fixId === fixId;
}

export function useShownFixConversation(): ShownFixConversation | null {
  const state = useSyncExternalStore(fixRuns.subscribe, fixRuns.read, fixRuns.read);
  const shown = state.shown;
  const run = shown ? state.runs.find((candidate) => candidate.branch === shown.fixId) : undefined;
  const conversation = shown ? run?.conversations[shown.stage] : undefined;
  if (!shown || !run || !conversation || run.phase === 'result' || run.phase === 'startFailed') return null;
  return { conversation, branch: run.branch, ...handlers(shown.fixId, shown.stage), hide: fixRuns.hide };
}
