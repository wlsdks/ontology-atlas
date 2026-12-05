import { CELEBRATION_MOTIONS, PLAY_ROW_FRAMES, type CelebrationMotion, type PlayMotion, type StageWorkMotion } from '@/shared/ui/marks/moru/moru-rows';

import type { TurnActivityKind } from '../../../turn-activity';
import { travelDistance, type TravelDirection } from './moru-floor';

/** What the open folder holds, as `isOrganizationFolder` reads it: code, or an organization's documents. */
export type FolderKind = 'codebase' | 'organization';

/** A thinking walk: a few strides away and back again. */
type Pace = 'pace';
export type StageAct = StageWorkMotion | Pace;

/**
 * What Moru may do for each kind of work, by folder, and how often against the others. Answer text
 * and commands keep the laptop beside other acts; an organization folder's work is paper, notes and
 * a board, so its own acts weigh most there.
 */
export const STAGE_ACTS: Readonly<Record<FolderKind, Readonly<Record<TurnActivityKind, Readonly<Partial<Record<StageAct, number>>>>>>> = {
  codebase: {
    thinking: { think: 3, pondering: 3, pace: 2 },
    reading: { read: 3, 'follow-link': 2, 'monitor-read': 2 },
    searching: { search: 3, compare: 3, 'follow-link': 1 },
    writing: { write: 3, 'folder-open': 2 },
    running: { code: 3, 'desk-type': 2, 'monitor-read': 1 },
    answering: { code: 3, 'desk-type': 2 },
  },
  organization: {
    thinking: { think: 3, pondering: 2, pace: 3 },
    reading: { 'notepad-jot': 4, read: 2, 'monitor-read': 1 },
    searching: { 'two-sheets': 4, compare: 2, search: 1 },
    writing: { 'pin-note': 4, write: 2, 'folder-open': 1 },
    running: { 'monitor-read': 2, 'desk-type': 2 },
    answering: { 'board-point': 4, 'desk-type': 2 },
  },
};

const PLAY = Object.keys(PLAY_ROW_FRAMES) as PlayMotion[];
/** Looking round and settling after a walk; it says nothing about the work. */
const ARRIVE = 'settle-in';

/** Acts remembered: none comes back while it is among the last three. */
export const RECALL = 3;
/** Work acts between two plays: at least this many, and up to three more, drawn anew each time. */
const PLAY_GAP_MIN = 3;
const PLAY_GAP_SPREAD = 4;
const TRAVEL_CHANCE = 0.35;
const ARRIVE_CHANCE = 0.5;
const PACE_STRIDES = 2;
const TRAVEL_STRIDES_MAX = 4;
/** Exported pixels: a new spot is at least this far from where Moru stands and from where it last stood. */
const SPOT_APART_PX = 24;

export interface StageMemory {
  /** Acts and walks, newest last; a walk is `travel`, the way out of a pace `pace`. */
  readonly recent: readonly string[];
  /** Where Moru stands, in exported pixels from the floor's centre. */
  readonly offset: number;
  /** Where Moru stood before its last walk. */
  readonly leftSpot: number | null;
  readonly workSincePlay: number;
  readonly playAfter: number;
  /** The act the last turn opened with; the next turn opens with another. */
  readonly opening: string | null;
  readonly celebration: CelebrationMotion | null;
  /** The way back of a pace under way. */
  readonly paceBack: { direction: TravelDirection; strides: number } | null;
}

export const FIRST_STAGE_MEMORY: StageMemory = {
  recent: [],
  offset: 0,
  leftSpot: null,
  workSincePlay: 0,
  playAfter: PLAY_GAP_MIN + 1,
  opening: null,
  celebration: null,
  paceBack: null,
};

export interface StageMoment {
  kind: TurnActivityKind;
  folder: FolderKind;
  /** How far from the floor's centre the cell may stand (`floorReach`). */
  reach: number;
  /** The kind of work began since the last step: Moru starts that work where it stands. */
  fresh: boolean;
  /** The first step of a turn. */
  opening: boolean;
}

export type StageMotion = StageWorkMotion | PlayMotion | typeof ARRIVE;
export type StageStep =
  | { type: 'act'; motion: StageMotion; role: 'work' | 'play' | 'arrive' }
  | { type: 'travel'; direction: TravelDirection; strides: number };

type Random = () => number;

function weightedPick<Item>(items: readonly (readonly [Item, number])[], random: Random): Item {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let point = random() * total;
  for (const [item, weight] of items) {
    point -= weight;
    if (point < 0) return item;
  }
  return items.at(-1)![0];
}

const remember = (memory: StageMemory, name: string): readonly string[] => [...memory.recent, name].slice(-RECALL);

/** Walks Moru could take from where it stands: inside the floor, and not back to the spot it just left. */
function walksFrom(memory: StageMemory, reach: number, maxStrides: number) {
  const walks: { direction: TravelDirection; strides: number }[] = [];
  for (const direction of ['right', 'left'] as const) {
    for (let strides = 1; strides <= maxStrides; strides += 1) {
      const to = memory.offset + travelDistance(direction, strides);
      if (Math.abs(to) > reach || Math.abs(to - memory.offset) < SPOT_APART_PX) continue;
      if (memory.leftSpot !== null && Math.abs(to - memory.leftSpot) < SPOT_APART_PX) continue;
      walks.push({ direction, strides });
    }
  }
  return walks;
}

function walk(memory: StageMemory, name: 'travel' | Pace, direction: TravelDirection, strides: number, paceBack: StageMemory['paceBack']) {
  const step: StageStep = { type: 'travel', direction, strides };
  const offset = memory.offset + travelDistance(direction, strides);
  return { step, memory: { ...memory, recent: remember(memory, name), leftSpot: memory.offset, offset, paceBack } };
}

/** A walk of one to four strides to a spot chosen at random among those `walksFrom` allows, or none. */
function anyWalk(memory: StageMemory, reach: number, random: Random) {
  const walks = walksFrom(memory, reach, TRAVEL_STRIDES_MAX);
  if (!walks.length) return null;
  const { direction, strides } = walks[Math.floor(random() * walks.length)]!;
  return walk(memory, 'travel', direction, strides, null);
}

function act(memory: StageMemory, moment: StageMoment, motion: StageMotion, role: 'work' | 'play' | 'arrive', random: Random) {
  const step: StageStep = { type: 'act', motion, role };
  return {
    step,
    memory: {
      ...memory,
      recent: remember(memory, motion),
      opening: moment.opening ? motion : memory.opening,
      workSincePlay: role === 'play' ? 0 : role === 'work' ? memory.workSincePlay + 1 : memory.workSincePlay,
      playAfter: role === 'play' ? PLAY_GAP_MIN + Math.floor(random() * PLAY_GAP_SPREAD) : memory.playAfter,
    },
  };
}

/**
 * What Moru does next, and what it then remembers. The kind of work sets the acts and their weights;
 * nothing among the last few acts comes back while another is allowed; a turn never opens as the last
 * one did; play comes after an uneven run of work and never while the answer arrives; walks come
 * between acts, never as a new kind of work begins. `random` is the only source of chance. O(acts + strides).
 */
export function nextStep(memory: StageMemory, moment: StageMoment, random: Random = Math.random): { step: StageStep; memory: StageMemory } {
  const quiet = moment.kind === 'answering';
  const settled = !moment.fresh && !moment.opening;
  const last = memory.recent.at(-1);
  const walked = last === 'travel' || last === 'pace';

  if (memory.paceBack && settled && moment.kind === 'thinking') {
    const { direction, strides } = memory.paceBack;
    if (Math.abs(memory.offset + travelDistance(direction, strides)) <= moment.reach) return walk(memory, 'travel', direction, strides, null);
  }
  const free: StageMemory = { ...memory, paceBack: null };

  if (settled && !quiet) {
    if (free.workSincePlay >= free.playAfter) {
      const play = PLAY.filter((motion) => !free.recent.includes(motion));
      if (play.length) return act(free, moment, play[Math.floor(random() * play.length)]!, 'play', random);
    }
    if (walked && !free.recent.includes(ARRIVE) && random() < ARRIVE_CHANCE) return act(free, moment, ARRIVE, 'arrive', random);
    const wander = !walked && random() < TRAVEL_CHANCE ? anyWalk(free, moment.reach, random) : null;
    if (wander) return wander;
  }

  const room = settled && !quiet ? walksFrom(free, moment.reach, PACE_STRIDES).filter((candidate) => candidate.strides === PACE_STRIDES) : [];
  const allowed = (Object.entries(STAGE_ACTS[moment.folder][moment.kind]) as [StageAct, number][]).filter(([name]) => name !== 'pace' || room.length > 0);
  const notOpening = allowed.filter(([name]) => !(moment.opening && name === free.opening));
  const unrecalled = notOpening.filter(([name]) => !free.recent.includes(name));
  if (!unrecalled.length && settled && !quiet) {
    // Every act of this kind is fresh in memory: a walk or play comes before any of them again.
    const wander = walked ? null : anyWalk(free, moment.reach, random);
    if (wander) return wander;
    const play = PLAY.filter((motion) => !free.recent.includes(motion));
    if (play.length) return act(free, moment, play[Math.floor(random() * play.length)]!, 'play', random);
  }
  const notLast = notOpening.filter(([name]) => name !== last);
  const name = weightedPick(unrecalled.length ? unrecalled : notLast.length ? notLast : allowed, random);
  if (name === 'pace') {
    const { direction, strides } = room[Math.floor(random() * room.length)]!;
    return walk(free, 'pace', direction, strides, { direction: direction === 'right' ? 'left' : 'right', strides });
  }
  return act(free, moment, name, 'work', random);
}

/** The finishing gesture: never the one the last turn ended with. */
export function nextCelebration(memory: StageMemory, random: Random = Math.random): { motion: CelebrationMotion; memory: StageMemory } {
  const choices = CELEBRATION_MOTIONS.filter((motion) => motion !== memory.celebration);
  const motion = choices[Math.floor(random() * choices.length)]!;
  return { motion, memory: { ...memory, celebration: motion } };
}
