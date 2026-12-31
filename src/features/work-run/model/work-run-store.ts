import {
  abandonRun,
  beginRun,
  closeCard,
  finishRun,
  hideCard,
  isRunActive,
  markHandled,
  markSeen,
  observeActivity,
  observeRead,
  type WorkRunActivity,
  type WorkRunOutcome,
} from './work-run';
import {
  beginScheduledRun,
  closeScheduledCard,
  finishScheduledRun,
  hideScheduledCard,
  isScheduledActive,
  observeScheduledDocument,
  observeScheduledStep,
  type ScheduledRunLane,
  type ScheduledRunResult,
  type ScheduledRunStep,
} from './scheduled-run';
import {
  closeMeaningCard,
  hideMeaningCard,
  isMeaningActive,
  meaningProgressOf,
  observeMeaning,
  type MeaningRunObservation,
} from './meaning-run';
import {
  beginTurnRun,
  closeTurnCard,
  finishTurnRun,
  hideTurnCard,
  isLibraryTurn,
  isTurnActive,
  observeTurnTool,
  observeTurnWork,
  stopTurnRun,
  turnToolFact,
  type TurnEndOutcome,
  type TurnRun,
  type TurnRunDoor,
  type TurnToolEvent,
  type TurnWorkReport,
} from './turn-run';
import {
  afterRequest,
  beginMappingRun,
  closeMappingCard,
  hideMappingCard,
  isMappingActive,
  observeMappingWork,
  stopMappingRun,
  type MappingFigures,
  type MappingRequestEnd,
  type MappingRun,
  type MappingStopCause,
} from './mapping-run';
import { clearProgress, paceProgress, readProgress, setProgress, subscribeToProgress } from './meaning-progress';
import {
  changeEveryRun,
  changeRun,
  checkKey,
  clearRuns,
  mappingKey,
  meaningKey,
  publish,
  readNoRuns,
  readRuns,
  scheduledKey,
  subscribeToRuns,
  turnKey,
  withEntry,
  withoutPast,
} from './run-snapshot';
import { clearStages, runStages, stageShowsAutomations, stageShowsCheck, stageShowsTurn } from './run-stages';

let stopTurn: { runId: number; stop: () => void } | null = null;
const scheduledStops = new Map<string, () => void>();
const turnStops = new Map<number, () => void>();
const mappingStops = new Map<string, () => void>();
/** The open folder's meaning Stop, registered by the app layer that knows the job. */
let meaningStop: (() => void) | null = null;
let nextId = 0;

function mappingOf(folder: string): MappingRun | null {
  const entry = readRuns().runs.get(mappingKey(folder));
  return entry?.kind === 'mapping' ? entry.run : null;
}

function stopMapping(folder: string, reason: MappingStopCause) {
  const run = mappingOf(folder);
  if (!run || changeRun('mapping', mappingKey(folder), (current) => stopMappingRun(current, reason)) === run) return;
  mappingStops.get(folder)?.();
}

/** Closing an active run only lowers its card; closing an ended one removes it, so the row reads the disk again. */
function closeMapping(run: MappingRun) {
  if (isMappingActive(run)) {
    changeRun('mapping', mappingKey(run.folder), closeMappingCard);
    return;
  }
  const runs = new Map(readRuns().runs);
  runs.delete(mappingKey(run.folder));
  publish({ runs });
}

/**
 * The app session's long runs, above every route: a screen that starts one may unmount while it
 * runs, and its result still lands here. Module state, so the turn's callbacks reach it from a
 * page that is gone. A call without a key addresses the wiki check, as the Library knows it.
 */
export const workRuns = {
  subscribe: subscribeToRuns,
  read: readRuns,
  readServer: readNoRuns,
  ...runStages,
  begin(input: { folder: string; owner: string; agent: string; startedAt: number }): number {
    nextId += 1;
    stopTurn = null;
    const { run: previous, runs: held } = readRuns();
    const runs = new Map(held);
    if (previous) runs.delete(checkKey(previous.id));
    const run = beginRun({ id: nextId, ...input }, previous);
    runs.set(checkKey(run.id), { kind: 'check', key: checkKey(run.id), run });
    publish({ runs, door: null });
    return nextId;
  },
  runOwnedBy(owner: string): number | null {
    const { run } = readRuns();
    return run?.owner === owner ? run.id : null;
  },
  observeActivity(runId: number, activity: WorkRunActivity | null) {
    changeRun('check', checkKey(runId), (run) => observeActivity(run, activity));
  },
  observeRead(runId: number, page: string) {
    changeRun('check', checkKey(runId), (run) => observeRead(run, page));
  },
  markHandled(folder: string, key: string) {
    changeEveryRun('check', (run) => (run.folder === folder ? markHandled(run, key) : run));
  },
  finish(id: number, outcome: WorkRunOutcome, at: number) {
    changeRun('check', checkKey(id), (run) => finishRun(run, outcome, at, stageShowsCheck(run)));
  },
  /** The run's Stop, reported by its own conversation; a conversation clears only its own. */
  setStop(runId: number, stop: (() => void) | null) {
    if (stop) stopTurn = { runId, stop };
    else if (stopTurn?.runId === runId) stopTurn = null;
  },
  stop() {
    const { run } = readRuns();
    if (!run || !isRunActive(run)) return;
    changeRun('check', checkKey(run.id), closeCard);
    if (stopTurn?.runId === run.id) stopTurn.stop();
  },
  hide() {
    changeEveryRun('check', hideCard);
  },
  close() {
    changeEveryRun('check', closeCard);
  },
  markSeen(folder: string) {
    changeEveryRun('check', (run) => (run.folder === folder ? markSeen(run) : run));
  },
  leaveFolder(folder: string, at: number) {
    publish({ folder });
    for (const entry of [...readRuns().runs.values()]) {
      if (entry.kind !== 'turn' || entry.run.folder === folder || !isTurnActive(entry.run) || entry.run.switched) continue;
      changeRun('turn', turnKey(entry.run.id), (turn) => stopTurnRun(turn, true));
      publish({ turnDoor: null });
      turnStops.get(entry.run.id)?.();
    }
    const { run } = readRuns();
    if (!run || run.folder === folder || !isRunActive(run)) return;
    publish({ runs: withEntry({ kind: 'check', key: checkKey(run.id), run: abandonRun(run, at) }), door: null });
    if (stopTurn?.runId === run.id) stopTurn.stop();
  },
  /** The open folder's root path: a mapping run of any other folder ends as switched. */
  enterFolderRoot(root: string | null) {
    publish({ folderRoot: root });
    for (const entry of [...readRuns().runs.values()]) {
      if (entry.kind === 'mapping' && entry.run.folder !== root) stopMapping(entry.run.folder, 'switched');
    }
  },

  beginScheduled(input: { id: string; roundId: string; name: string; lane: ScheduledRunLane; folder: string | null; startedAt: number }): string {
    const key = scheduledKey(input.id);
    const runs = withoutPast(readRuns().runs);
    runs.set(key, { kind: 'scheduled', key, run: beginScheduledRun(input) });
    publish({ runs });
    return key;
  },
  observeScheduledDocument(key: string, path: string, counts: boolean) {
    changeRun('scheduled', key, (run) => observeScheduledDocument(run, path, counts));
  },
  observeScheduledStep(key: string, step: ScheduledRunStep) {
    changeRun('scheduled', key, (run) => observeScheduledStep(run, step));
  },
  finishScheduled(key: string, end: { stopped: true } | { stopped: false; result: ScheduledRunResult }, at: number) {
    scheduledStops.delete(key);
    changeRun('scheduled', key, (run) => finishScheduledRun(run, end, at, stageShowsAutomations()));
  },
  setScheduledStop(key: string, stop: (() => void) | null) {
    if (stop) scheduledStops.set(key, stop);
    else scheduledStops.delete(key);
  },

  stopRun(key: string) {
    const entry = readRuns().runs.get(key);
    if (entry?.kind === 'check') {
      if (entry.run.id === readRuns().run?.id) workRuns.stop();
      return;
    }
    if (entry?.kind === 'meaning') {
      if (!isMeaningActive(entry.run)) return;
      changeRun('meaning', key, closeMeaningCard);
      if (entry.run.folder === readRuns().folder) meaningStop?.();
      return;
    }
    if (entry?.kind === 'mapping') {
      stopMapping(entry.run.folder, 'press');
      return;
    }
    if (entry?.kind === 'turn') {
      if (!isTurnActive(entry.run) || entry.run.phase === 'stopping') return;
      changeRun('turn', turnKey(entry.run.id), (run) => stopTurnRun(run, false));
      turnStops.get(entry.run.id)?.();
      return;
    }
    if (!entry || !isScheduledActive(entry.run)) return;
    changeRun('scheduled', key, closeScheduledCard);
    scheduledStops.get(key)?.();
  },
  hideActive() {
    changeEveryRun('check', hideCard);
    changeEveryRun('scheduled', hideScheduledCard);
    const { folder } = readRuns();
    if (folder !== null) changeRun('meaning', meaningKey(folder), hideMeaningCard);
    changeEveryRun('turn', hideTurnCard);
    changeEveryRun('mapping', hideMappingCard);
  },
  closeRun(key: string) {
    const entry = readRuns().runs.get(key);
    if (entry?.kind === 'check') changeRun('check', checkKey(entry.run.id), closeCard);
    else if (entry?.kind === 'meaning') changeRun('meaning', key, closeMeaningCard);
    else if (entry?.kind === 'turn') changeRun('turn', turnKey(entry.run.id), closeTurnCard);
    else if (entry?.kind === 'mapping') closeMapping(entry.run);
    else if (entry) changeRun('scheduled', key, closeScheduledCard);
  },

  /**
   * The open folder's meaning job as the app layer read it. The run changes only when its phase
   * or its card does; its figures go to `readMeaningProgress` at most once per interval.
   */
  observeMeaning(folder: string, observation: MeaningRunObservation | null, stageShown: boolean, at: number) {
    const key = meaningKey(folder);
    const entry = readRuns().runs.get(key);
    const previous = entry?.kind === 'meaning' ? entry.run : null;
    const next = observeMeaning(previous, observation, { folder, at, stageShown, nextId: () => (nextId += 1) });
    if (next !== previous) {
      const runs = new Map(readRuns().runs);
      if (next) runs.set(key, { kind: 'meaning', key, run: next });
      else runs.delete(key);
      publish({ runs, meaningStage: next !== null && stageShown });
    } else {
      publish({ meaningStage: next !== null && stageShown });
    }
    if (observation?.quiet && next !== null && next === previous && readProgress()?.runId === next.id) return;
    const nextProgress = next && observation ? meaningProgressOf(next.id, observation) : null;
    const turned = next === null || next !== previous || readProgress()?.runId !== next.id;
    if (turned || nextProgress === null) setProgress(nextProgress, at);
    else paceProgress(nextProgress, at);
  },
  readMeaningProgress: readProgress,
  subscribeMeaningProgress: subscribeToProgress,
  setMeaningStop(stop: (() => void) | null) {
    meaningStop = stop;
  },
  /** `stop` ends the turn in its conversation; null while the caller gives it with `setTurnStop`. */
  beginTurn({ stop, ...input }: { folder: string; folderName: string; owner: string; runtimeId: string; agent: string; door: TurnRunDoor; request: string; rewrites?: string; startedAt: number; waitsForAgent?: boolean; stop: (() => void) | null }): number {
    nextId += 1;
    if (stop) turnStops.set(nextId, stop);
    const runs = withoutPast(readRuns().runs);
    const run = beginTurnRun({ id: nextId, ...input });
    runs.set(turnKey(run.id), { kind: 'turn', key: turnKey(run.id), run });
    publish({ runs });
    return run.id;
  },
  turnOwnedBy(owner: string): number | null {
    for (const entry of readRuns().runs.values()) {
      if (entry.kind === 'turn' && entry.run.owner === owner && isTurnActive(entry.run)) return entry.run.id;
    }
    return null;
  },
  activeTurn(folder: string): TurnRun | null {
    for (const entry of readRuns().runs.values()) {
      if (entry.kind === 'turn' && entry.run.folder === folder && isTurnActive(entry.run)) return entry.run;
    }
    return null;
  },
  observeTurnWork(id: number, work: TurnWorkReport | null, at: number) {
    changeRun('turn', turnKey(id), (run) => observeTurnWork(run, work, at));
  },
  observeTurnTool(id: number, event: TurnToolEvent, vaultRoot: string) {
    changeRun('turn', turnKey(id), (run) => observeTurnTool(run, turnToolFact(event, vaultRoot)));
  },
  setTurnStop(id: number, stop: (() => void) | null) {
    if (stop) turnStops.set(id, stop);
    else turnStops.delete(id);
  },
  finishTurn(id: number, end: { outcome: TurnEndOutcome; events: readonly TurnToolEvent[]; vaultRoot: string }, at: number) {
    turnStops.delete(id);
    changeRun('turn', turnKey(id), (run) => finishTurnRun(run, end, at, stageShowsTurn(run)));
  },
  /** The Library on screen reads its own ended turns; another screen's turn waits for that screen. */
  seeLibraryTurns(folder: string) {
    changeEveryRun('turn', (run) => (run.folder === folder && isLibraryTurn(run) && !isTurnActive(run) && run.unseen ? { ...run, unseen: false } : run));
  },

  /** Starts the folder's mapping run at a press; null while one is already active there. */
  beginMapping(input: { folder: string; folderName: string; project: string | null; agent: string; figures: MappingFigures | null; startedAt: number }): MappingRun | null {
    const previous = mappingOf(input.folder);
    if (previous && isMappingActive(previous)) return null;
    nextId += 1;
    const run = beginMappingRun({ id: nextId, ...input });
    publish({ runs: withEntry({ kind: 'mapping', key: mappingKey(input.folder), run }) });
    return run;
  },
  /** The agent's latest report, paced by the caller; an unchanged line publishes at most once a minute. */
  observeMappingWork(folder: string, work: TurnWorkReport | null, at: number) {
    changeRun('mapping', mappingKey(folder), (run) => observeMappingWork(run, work, at));
  },
  /** Ends the running request; the run returned is `running` when the next request should be sent. */
  endMappingBatch(folder: string, end: MappingRequestEnd): MappingRun | null {
    const next = changeRun('mapping', mappingKey(folder), (run) => afterRequest(run, end));
    if (next && !isMappingActive(next)) mappingStops.delete(folder);
    return next;
  },
  /** The person's own message while no request runs: the run ends at once, so they can ask. */
  stopMappingForMessage(folder: string) {
    stopMapping(folder, 'message');
  },
  /** A request of the folder's active run went out in this conversation. */
  noteMappingSession(folder: string, sessionId: string) {
    const run = mappingOf(folder);
    if (!run || !isMappingActive(run)) return;
    const { mappingSessions } = readRuns();
    const known = mappingSessions.find((entry) => entry.runId === run.id);
    if (known?.sessionIds.includes(sessionId)) return;
    const entry = { runId: run.id, sessionIds: [...(known?.sessionIds ?? []), sessionId] };
    publish({ mappingSessions: known ? mappingSessions.map((other) => (other === known ? entry : other)) : [...mappingSessions, entry] });
  },
  /** The driver's Stop: it must end the running request, which then reaches `endMappingBatch`. */
  setMappingStop(folder: string, stop: (() => void) | null) {
    if (stop) mappingStops.set(folder, stop);
    else mappingStops.delete(folder);
  },

  reset() {
    stopTurn = null;
    scheduledStops.clear();
    meaningStop = null;
    turnStops.clear();
    mappingStops.clear();
    clearStages();
    clearRuns();
    clearProgress();
  },
};
