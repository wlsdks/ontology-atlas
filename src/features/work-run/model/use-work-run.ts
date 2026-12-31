import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { elapsedParts } from '@/shared/lib/agent-activity/elapsed';
import { useIsScreenOnShow } from '@/shared/lib/navigation/use-is-screen-on-show';

import { isMappingActive, type MappingRun } from './mapping-run';
import { isMeaningActive, type MeaningProgress } from './meaning-run';
import { isScheduledActive, stageOf, type ScheduledRun, type ScheduledStage } from './scheduled-run';
import { elapsedMs, isRunActive, type WorkRun } from './work-run';
import { isLibraryTurn, isTurnActive, type TurnRun } from './turn-run';
import type { SeatRun, WorkRunSnapshot } from './run-snapshot';
import { workRuns } from './work-run-store';

export function useWorkRunSnapshot(): WorkRunSnapshot {
  return useSyncExternalStore(workRuns.subscribe, workRuns.read, workRuns.readServer);
}

export function useFolderWorkRun(folder: string): WorkRun | null {
  const { run } = useWorkRunSnapshot();
  return run && run.folder === folder ? run : null;
}

function holdsSeat(entry: SeatRun, snapshot: WorkRunSnapshot): boolean {
  if (shownElsewhere(entry, snapshot)) return false;
  if (entry.kind === 'turn') return entry.run.card === 'open' && snapshot.turnStage !== entry.run.owner;
  if (entry.kind === 'mapping') return entry.run.card === 'open' && snapshot.mappingStage !== entry.run.folder;
  const { run } = entry;
  if (run.card !== 'open' || run.phase === 'stopped') return false;
  if (entry.kind === 'meaning') return entry.run.folder === snapshot.folder && !snapshot.meaningStage;
  return entry.kind === 'check'
    ? snapshot.stageFolder !== entry.run.folder
    : snapshot.scheduledStage !== stageOf(entry.run) && entry.run.folder === snapshot.folder;
}

/** An asking run whose own request a screen shows and answers: its card steps aside. A run whose key is not known stays. */
function shownElsewhere(entry: SeatRun, snapshot: WorkRunSnapshot): boolean {
  if (entry.kind === 'turn') return entry.run.phase === 'asking' && !!entry.run.ask?.waitKey && snapshot.waitsShown.has(entry.run.ask.waitKey);
  if (entry.kind === 'mapping') return entry.run.phase === 'asking' && !!entry.run.waitKey && snapshot.waitsShown.has(entry.run.waitKey);
  return false;
}

const asking = (entry: SeatRun) => (entry.kind === 'turn' || entry.kind === 'mapping') && entry.run.phase === 'asking';

/**
 * The runs the card speaks for, oldest first: the card names the last, the person's latest,
 * unless a turn waits for permission, which takes the card over a run that is only working.
 */
export function seatRuns(snapshot: WorkRunSnapshot): SeatRun[] {
  return [...snapshot.runs.values()]
    .filter((entry) => holdsSeat(entry, snapshot))
    .sort((a, b) => Number(asking(a)) - Number(asking(b)) || a.run.startedAt - b.run.startedAt);
}

/**
 * The run the Library tile's ring follows: the wiki check, a writing turn or the meaning
 * preparation of the open folder, whichever the card names while it works, else the one started
 * last. A mapping run rings the map tile instead, and another screen's turn that screen's tile.
 */
export function libraryRingRun(snapshot: WorkRunSnapshot, folder: string): SeatRun | null {
  const working = [...snapshot.runs.values()]
    .filter((entry) => entry.kind !== 'scheduled' && entry.kind !== 'mapping' && !(entry.kind === 'turn' && !isLibraryTurn(entry.run))
      && entry.run.folder === folder && isSeatRunActive(entry))
    .sort((a, b) => a.run.startedAt - b.run.startedAt);
  const named = seatRuns(snapshot).at(-1);
  return working.find((entry) => entry.key === named?.key) ?? working.at(-1) ?? null;
}

export function workCardHoldsSeat(snapshot: WorkRunSnapshot): boolean {
  for (const entry of snapshot.runs.values()) if (holdsSeat(entry, snapshot)) return true;
  return false;
}

export function isSeatRunActive(entry: SeatRun): boolean {
  if (entry.kind === 'meaning') return isMeaningActive(entry.run);
  if (entry.kind === 'mapping') return isMappingActive(entry.run);
  if (entry.kind === 'turn') return isTurnActive(entry.run);
  return entry.kind === 'check' ? isRunActive(entry.run) : isScheduledActive(entry.run);
}

/** The meaning run's figures, at most four times a second; read only by the leaves that draw them. */
export function useMeaningProgress(): MeaningProgress | null {
  return useSyncExternalStore(workRuns.subscribeMeaningProgress, workRuns.readMeaningProgress, () => null);
}

/**
 * This folder's turn that is still running, whichever screen started it and wherever its
 * conversation is: one writer per folder, so every screen that starts a turn waits for it.
 */
export function useActiveTurn(folder: string): TurnRun | null {
  const { runs } = useWorkRunSnapshot();
  for (const entry of runs.values()) {
    if (entry.kind === 'turn' && entry.run.folder === folder && isTurnActive(entry.run)) return entry.run;
  }
  return null;
}

export function folderMappingRun(snapshot: WorkRunSnapshot, folder: string): MappingRun | null {
  const entry = snapshot.runs.get(`mapping:${folder}`);
  return entry?.kind === 'mapping' ? entry.run : null;
}

/** This folder's mapping run, running or ended and not yet closed, wherever its conversation is. */
export function useFolderMappingRun(folder: string): MappingRun | null {
  return folderMappingRun(useWorkRunSnapshot(), folder);
}

/** The conversations every mapping run of this launch sent its requests in. */
export function useMappingSessions() {
  return useWorkRunSnapshot().mappingSessions;
}

/** Registers the map conversation's mapping row as the stage of the folder's run while it is on screen. */
export function useMappingStage(folder: string, shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    workRuns.enterMappingStage(folder);
    return () => workRuns.leaveMappingStage(folder);
  }, [folder, shown]);
}

/**
 * Registers a conversation as the stage of the turn it runs while it is on screen; a turn that ends
 * while a navigation is leaving that screen keeps its card for the next one.
 */
export function useTurnStage(owner: string, shown: boolean) {
  const isScreenOnShow = useIsScreenOnShow();
  useEffect(() => {
    if (!shown) return;
    workRuns.enterTurnStage(owner, isScreenOnShow);
    return () => workRuns.leaveTurnStage(owner);
  }, [isScreenOnShow, owner, shown]);
}

/** The open folder's scheduled runs, oldest first; another folder's never show here. */
export function useScheduledRuns(): ScheduledRun[] {
  const snapshot = useWorkRunSnapshot();
  const runs: ScheduledRun[] = [];
  for (const entry of snapshot.runs.values()) {
    if (entry.kind === 'scheduled' && entry.run.folder === snapshot.folder) runs.push(entry.run);
  }
  return runs;
}

/**
 * Registers `stage` as the screen of its runs while it is mounted; a run that ends
 * while a navigation is leaving it keeps its card for the next screen.
 */
export function useScheduledStage(stage: ScheduledStage, shown: boolean) {
  const isScreenOnShow = useIsScreenOnShow();
  useEffect(() => {
    if (!shown) return;
    workRuns.enterScheduledStage(stage, isScreenOnShow);
    return () => workRuns.leaveScheduledStage(stage);
  }, [isScreenOnShow, shown, stage]);
}

/** Registers Running as the stage of the requests its board shows, by `chatWaits` key, while it is on screen. */
export function useWaitsStage(keys: readonly string[]) {
  const joined = keys.toSorted().join('\n');
  useEffect(() => {
    if (!joined) return;
    workRuns.showWaits(new Set(joined.split('\n')));
    return () => workRuns.showWaits(NO_KEYS);
  }, [joined]);
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** Ticks once a second while the run is active and stops in the render that ends it. */
export function useWorkRunElapsed(run: Pick<WorkRun, 'phase' | 'startedAt' | 'endedAt'> | ScheduledRun | Pick<TurnRun, 'phase' | 'startedAt' | 'endedAt'> | null): string | null {
  const t = useTranslations('agentTalk');
  const active = run !== null && (run.phase === 'running' || run.phase === 'asking' || run.phase === 'stopping');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1_000);
    return () => window.clearInterval(timer);
  }, [active]);
  if (!run) return null;
  return elapsedLabel(t, elapsedMs(run, Math.max(now, run.startedAt)));
}

function elapsedLabel(t: ReturnType<typeof useTranslations<'agentTalk'>>, ms: number): string {
  const { hours, minutes, seconds } = elapsedParts(ms);
  if (hours > 0) return t('elapsedHours', { hours, minutes });
  if (minutes > 0) return t('elapsedMinutes', { minutes, seconds });
  return t('elapsedSeconds', { seconds });
}

/** The time a request has waited, ticking once a second; it reads the real time on every tick. */
export function useWaitedLabel(since: number | null): string | null {
  const t = useTranslations('agentTalk');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? null : elapsedLabel(t, Math.max(0, now - since));
}

/**
 * Registers the Check results stage for a folder while it is mounted, so the card stands down; a
 * check that ends while a navigation is leaving the stage's screen keeps its card for the next one.
 */
export function useWorkRunStage(folder: string, shown: boolean) {
  const isScreenOnShow = useIsScreenOnShow();
  useEffect(() => {
    if (!shown) return;
    workRuns.enterStage(folder, isScreenOnShow);
    return () => workRuns.leaveStage(folder);
  }, [folder, isScreenOnShow, shown]);
}
