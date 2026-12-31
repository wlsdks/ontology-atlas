import { closeCard, isRunActive, markSeen, type WorkRun } from './work-run';
import { closeMeaningCard } from './meaning-run';
import { changeEveryRun, changeRun, checkKey, publish, readRuns, turnKey, withEntry, type TurnDoor, type WorkRunDoor } from './run-snapshot';
import { markScheduledSeen, stageOf, type ScheduledRun, type ScheduledStage } from './scheduled-run';
import { closeTurnCard, isTurnActive, seeTurn, type TurnRun } from './turn-run';

type MeaningDoor = 'ask' | 'library';
type OnShow = (() => boolean) | null;

/** Asks whether the screen a stage stands on is still the one a person is on; set while that stage stands. */
const stageOnShow: Record<'check' | 'turn' | 'scheduled', OnShow> = { check: null, turn: null, scheduled: null };
/** Registered by the app layer, which knows the screens. */
let meaningDoor: ((kind: MeaningDoor) => void) | null = null;

/** A stage still mounted on a screen being left draws nothing the person will see, so the card carries the result. */
const isOnShow = (stage: keyof typeof stageOnShow) => stageOnShow[stage]?.() ?? true;
export const stageShowsCheck = (run: WorkRun) => readRuns().stageFolder === run.folder && isOnShow('check');
export const stageShowsTurn = (run: TurnRun) => readRuns().turnStage === run.owner && isOnShow('turn');
export const stageShowsScheduled = (run: ScheduledRun) => readRuns().scheduledStage === stageOf(run) && isOnShow('scheduled');

/** Which run's own place is on screen, so its card stands down, and where a card's press asks to go. */
export const runStages = {
  enterStage(folder: string, onShow: OnShow = null) {
    stageOnShow.check = onShow;
    publish({ stageFolder: folder });
    const { run } = readRuns();
    if (run && run.folder === folder && !isRunActive(run)) changeRun('check', checkKey(run.id), markSeen);
  },
  leaveStage(folder: string) {
    if (readRuns().stageFolder !== folder) return;
    stageOnShow.check = null;
    publish({ stageFolder: null });
  },
  openDoor(kind: WorkRunDoor) {
    const { run } = readRuns();
    if (!run) return;
    const next = kind === 'results' ? markSeen(run) : closeCard(run);
    publish({ door: { runId: run.id, kind }, runs: withEntry({ kind: 'check', key: checkKey(run.id), run: next }) });
  },
  takeDoor(runId: number) {
    if (readRuns().door?.runId === runId) publish({ door: null });
  },
  enterScheduledStage(stage: ScheduledStage, onShow: OnShow = null) {
    stageOnShow.scheduled = onShow;
    publish({ scheduledStage: stage });
    changeEveryRun('scheduled', (run) => (stageOf(run) === stage ? markScheduledSeen(run) : run));
  },
  leaveScheduledStage(stage: ScheduledStage) {
    if (readRuns().scheduledStage !== stage) return;
    stageOnShow.scheduled = null;
    publish({ scheduledStage: null });
  },
  /** Running answers the requests on its board in place, so a card asking one of them steps aside. */
  showWaits(keys: ReadonlySet<string>) {
    publish({ waitsShown: keys });
  },
  setMeaningDoor(open: ((kind: MeaningDoor) => void) | null) {
    meaningDoor = open;
  },
  openMeaningDoor(key: string, kind: MeaningDoor) {
    changeRun('meaning', key, closeMeaningCard);
    meaningDoor?.(kind);
  },
  enterTurnStage(owner: string, onShow: OnShow = null) {
    stageOnShow.turn = onShow;
    publish({ turnStage: owner });
    changeEveryRun('turn', (run) => (run.owner === owner ? seeTurn(run) : run));
  },
  leaveTurnStage(owner: string) {
    if (readRuns().turnStage !== owner) return;
    stageOnShow.turn = null;
    publish({ turnStage: null });
  },
  openTurnDoor(door: TurnDoor) {
    changeRun('turn', turnKey(door.turnId), (run) => (isTurnActive(run) ? run : closeTurnCard(run)));
    publish({ turnDoor: door });
  },
  takeTurnDoor(turnId: number) {
    if (readRuns().turnDoor?.turnId === turnId) publish({ turnDoor: null });
  },
  enterMappingStage(folder: string) {
    publish({ mappingStage: folder });
  },
  leaveMappingStage(folder: string) {
    if (readRuns().mappingStage === folder) publish({ mappingStage: null });
  },
};

export function clearStages() {
  Object.assign(stageOnShow, { check: null, turn: null, scheduled: null });
  meaningDoor = null;
}
