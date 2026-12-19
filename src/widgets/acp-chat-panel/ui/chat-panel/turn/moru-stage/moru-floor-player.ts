import type { TurnActivityKind } from '../../../turn-activity';
import { CELL_PX, actPoses, floorReach, travelPoses, type FloorPose } from './moru-floor';
import { nextCelebration, nextStep, type FolderKind, type StageMemory, type StageStep } from './moru-playlist';
import { afterDelay, type CancelDelay } from '@/shared/lib/scheduling/sleep';

export interface FloorScene {
  kind: TurnActivityKind;
  folder: FolderKind;
  /** The turn ended with an answer: Moru finishes where it stands. */
  finishing: boolean;
}

/** The neutral pose an act opens on is the one the last act closed on, so it holds only a beat. */
const OPENING_HOLD_MS = 360;
/** How much faster play and walks run once real work calls them off, and any act once the turn has ended. */
const HURRY = 2;

interface Plan {
  poses: FloorPose[];
  /** Where the turn back to rest begins, for a walk cut short at the end of a stride. */
  exitAt: number | null;
  /** Play and walks give way to real work; work acts run out. */
  yields: boolean;
  role: 'work' | 'play' | 'arrive' | 'travel' | 'finish';
}

function planOf(step: StageStep): Plan {
  if (step.type === 'travel') {
    const poses = travelPoses(step.direction, step.strides);
    let exitAt = poses.length;
    while (exitAt > 0 && !poses[exitAt - 1]!.strideEnd) exitAt -= 1;
    return { poses, exitAt, yields: true, role: 'travel' };
  }
  const poses = actPoses(step.motion);
  poses[0] = { ...poses[0]!, ms: Math.min(poses[0]!.ms, OPENING_HOLD_MS) };
  return { poses, exitAt: null, yields: step.role !== 'work', role: step.role };
}

/**
 * Plays Moru along the floor one pose at a time: each pose's cell and the walk's whole-pixel step are
 * written on the same beat, so the planted contact never slides. A timer per pose runs only while the
 * floor is on screen in a visible window; `destroy` clears it. Returns `scene`, which the stage calls as
 * the turn's work changes.
 */
export function moruFloorPlayer({
  floor,
  walker,
  cell,
  memory: firstMemory,
  scene: firstScene,
  random = Math.random,
  onMemory,
  onFinishStart,
}: {
  floor: HTMLElement;
  walker: HTMLElement;
  cell: HTMLElement;
  memory: StageMemory;
  scene: FloorScene;
  random?: () => number;
  onMemory: (memory: StageMemory) => void;
  onFinishStart: () => void;
}) {
  let memory = firstMemory;
  let scene = firstScene;
  let reach = floorReach(floor.clientWidth);
  let offset = Math.max(-reach, Math.min(reach, memory.offset));
  let plan: Plan | null = null;
  let index = 0;
  let timer: CancelDelay | null = null;
  let visible = false;
  let ended = false;
  let finishStarted = false;
  let lastKind: TurnActivityKind | null = null;
  let calledOff = false;
  let row = '';

  const draw = (pose: FloorPose) => {
    offset += pose.dx;
    if (pose.row !== row) {
      row = pose.row;
      cell.style.backgroundImage = `url(/brand/mascot-${row}-row-128.png)`;
      cell.style.backgroundSize = `auto ${CELL_PX}px`;
      cell.dataset.moruMotion = row;
    }
    cell.style.backgroundPosition = `${-pose.cell * CELL_PX}px 0`;
    cell.dataset.moruCell = String(pose.cell);
    walker.style.transform = `translateX(${Math.floor((floor.clientWidth - CELL_PX) / 2) + offset}px)`;
    walker.dataset.moruOffset = String(offset);
  };

  const startFinish = () => {
    const finish = nextCelebration(memory, random);
    memory = { ...finish.memory, offset };
    onMemory(memory);
    finishStarted = true;
    onFinishStart();
    return { poses: actPoses(finish.motion), exitAt: null, yields: false, role: 'finish' as const };
  };

  const nextPlan = (): Plan | null => {
    memory = { ...memory, offset };
    if (plan?.role === 'finish') return null;
    if (scene.finishing) return startFinish();
    const opening = lastKind === null;
    const result = nextStep(memory, { kind: scene.kind, folder: scene.folder, reach, fresh: !opening && lastKind !== scene.kind, opening }, random);
    lastKind = scene.kind;
    memory = result.memory;
    onMemory(memory);
    calledOff = false;
    return planOf(result.step);
  };

  const schedule = () => {
    if (timer !== null || ended || !visible || !plan) return;
    const pose = plan.poses[index]!;
    const hurried = calledOff && (plan.yields || scene.finishing);
    timer = afterDelay(advance, hurried ? pose.ms / HURRY : pose.ms);
  };

  function advance() {
    timer = null;
    if (!plan) return;
    const cut = calledOff && plan.exitAt !== null && plan.poses[index]!.strideEnd;
    index = cut ? plan.exitAt! : index + 1;
    if (index >= plan.poses.length) {
      const next = nextPlan();
      if (!next) {
        ended = true;
        floor.dataset.waitingMotion = 'still';
        return;
      }
      plan = next;
      index = 0;
      floor.dataset.moruAct = plan.role;
    }
    draw(plan.poses[index]!);
    schedule();
  }

  const update = () => {
    if (ended) return;
    floor.dataset.waitingMotion = visible && !document.hidden ? 'running' : 'paused';
    if (visible && !document.hidden) schedule();
    else if (timer !== null) {
      timer?.();
      timer = null;
    }
    // Hidden or off screen, the end of the turn needs no walk to be seen: the gesture's first pose stands.
    if (scene.finishing && !finishStarted && floor.dataset.waitingMotion === 'paused') {
      plan = startFinish();
      index = 0;
      floor.dataset.moruAct = plan.role;
      draw(plan.poses[0]!);
    }
  };

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting === true;
    update();
  });
  observer.observe(floor);
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    reach = floorReach(floor.clientWidth);
    offset = Math.max(-reach, Math.min(reach, offset));
    if (plan) draw({ ...plan.poses[index]!, dx: 0 });
  });
  resize?.observe(floor);
  document.addEventListener('visibilitychange', update);

  plan = nextPlan();
  index = 0;
  if (plan) {
    floor.dataset.moruAct = plan.role;
    draw(plan.poses[0]!);
  }
  update();

  return {
    scene(next: FloorScene) {
      if (next.kind !== scene.kind || (next.finishing && !scene.finishing)) calledOff = true;
      scene = next;
      update();
    },
    destroy() {
      ended = true;
      timer?.();
      observer.disconnect();
      resize?.disconnect();
      document.removeEventListener('visibilitychange', update);
    },
  };
}
