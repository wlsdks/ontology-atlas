import { describe, expect, it } from 'vitest';

import { PLAY_ROW_FRAMES } from '@/shared/ui/marks/moru/moru-rows';

import type { TurnActivityKind } from '../../../turn-activity';
import { floorReach, travelDistance } from './moru-floor';
import { FIRST_STAGE_MEMORY, RECALL, STAGE_ACTS, nextCelebration, nextStep, type FolderKind, type StageMemory, type StageStep } from './moru-playlist';

const KINDS = Object.keys(STAGE_ACTS.codebase) as TurnActivityKind[];
const FOLDERS: FolderKind[] = ['codebase', 'organization'];
const LAPTOP = new Set(['code', 'desk-type']);
const isPlay = (name: string) => name in PLAY_ROW_FRAMES;
/** The narrowest conversation panel's band and a wide one, in CSS pixels. */
const NARROW = floorReach(280);
const WIDE = floorReach(960);

/** A small seeded generator, so every run walks the same choices. */
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x1_0000_0000;
  };
}

const nameOf = (step: StageStep) => (step.type === 'act' ? step.motion : 'travel');

/** Steps of one kind of work from a given memory, as the stage asks for them: the first opens a turn. */
function run(kind: TurnActivityKind, folder: FolderKind, steps: number, random: () => number, reach = WIDE, from: StageMemory = FIRST_STAGE_MEMORY) {
  let memory = from;
  const out: { step: StageStep; memory: StageMemory }[] = [];
  for (let index = 0; index < steps; index += 1) {
    const result = nextStep(memory, { kind, folder, reach, fresh: false, opening: index === 0 }, random);
    out.push(result);
    memory = result.memory;
  }
  return out;
}

describe('Moru stage chooser', () => {
  it('chooses only acts allowed for the kind of work and folder, play, settling in, or a walk', () => {
    for (const folder of FOLDERS) {
      for (const kind of KINDS) {
        const allowed = new Set([...Object.keys(STAGE_ACTS[folder][kind]), ...Object.keys(PLAY_ROW_FRAMES), 'settle-in']);
        for (const { step } of run(kind, folder, 300, seeded(7 + kind.length))) {
          if (step.type === 'act') expect(allowed, `${folder} ${kind}`).toContain(step.motion);
        }
      }
    }
  });

  it('gives an organization folder its own acts, and never the laptop as the only act of a kind', () => {
    for (const kind of KINDS) {
      expect(Object.keys(STAGE_ACTS.organization[kind]).filter((name) => !LAPTOP.has(name)).length, kind).toBeGreaterThan(0);
      const chosen = new Set(run(kind, 'organization', 200, seeded(31)).map(({ step }) => nameOf(step)));
      expect([...chosen].filter((name) => !LAPTOP.has(name) && !isPlay(name) && name !== 'travel').length, kind).toBeGreaterThan(0);
    }
    for (const act of ['notepad-jot', 'two-sheets', 'pin-note', 'board-point']) {
      expect(KINDS.some((kind) => act in STAGE_ACTS.organization[kind])).toBe(true);
      expect(KINDS.some((kind) => act in STAGE_ACTS.codebase[kind]), `${act} is an organization folder's act`).toBe(false);
    }
  });

  it('never brings an act back while it is among the last few, nor twice in a row while the answer arrives', () => {
    for (const folder of FOLDERS) {
      for (const kind of KINDS) {
        for (const seed of [1, 2, 3, 4, 5]) {
          const names = run(kind, folder, 120, seeded(seed)).map(({ step }) => nameOf(step));
          const window = kind === 'answering' ? 1 : RECALL - 1;
          names.forEach((name, index) => {
            if (name === 'travel') return;
            expect(names.slice(Math.max(0, index - window), index), `${folder} ${kind} seed ${seed} step ${index}`).not.toContain(name);
          });
        }
      }
    }
  });

  it('never plays or walks while the answer arrives, and plays at uneven intervals otherwise', () => {
    for (const folder of FOLDERS) {
      expect(run('answering', folder, 200, seeded(11)).some(({ step }) => step.type === 'travel' || isPlay(nameOf(step)))).toBe(false);
    }
    const names = run('reading', 'codebase', 400, seeded(5)).map(({ step }) => nameOf(step));
    const plays = names.flatMap((name, index) => (isPlay(name) ? [index] : []));
    const gaps = new Set(plays.slice(1).map((at, index) => at - plays[index]!));
    expect(plays.length).toBeGreaterThan(10);
    expect(gaps.size, 'the gaps between plays differ').toBeGreaterThan(2);
  });

  it('cannot open a stretch of thinking with think, pondering and play in a row', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const names = run('thinking', 'codebase', 3, seeded(seed)).map(({ step }) => nameOf(step));
      expect(names[0] === 'think' && names[1] === 'pondering' && isPlay(names[2]!), `seed ${seed}: ${names.join(', ')}`).toBe(false);
    }
  });

  it('starts a new kind of work with that work, never a walk or play', () => {
    let memory = run('thinking', 'codebase', 12, seeded(3)).at(-1)!.memory;
    for (const kind of ['reading', 'searching', 'writing', 'running'] as const) {
      for (let seed = 1; seed <= 30; seed += 1) {
        const { step } = nextStep(memory, { kind, folder: 'codebase', reach: WIDE, fresh: true, opening: false }, seeded(seed));
        expect(step.type === 'act' && step.role === 'work', `${kind} seed ${seed}`).toBe(true);
      }
      memory = nextStep(memory, { kind, folder: 'codebase', reach: WIDE, fresh: true, opening: false }, seeded(1)).memory;
    }
  });

  it('keeps Moru inside the floor on the narrowest and the widest band', () => {
    for (const reach of [NARROW, WIDE]) {
      for (const folder of FOLDERS) {
        for (const seed of [1, 2, 3, 4, 5, 6]) {
          let offset = 0;
          for (const { step, memory } of run('thinking', folder, 200, seeded(seed), reach)) {
            if (step.type === 'travel') offset += travelDistance(step.direction, step.strides);
            expect(memory.offset).toBe(offset);
            expect(Math.abs(offset), `reach ${reach}`).toBeLessThanOrEqual(reach);
          }
        }
      }
    }
    expect(run('thinking', 'codebase', 200, seeded(9), WIDE).filter(({ step }) => step.type === 'travel').length, 'a wide band is walked').toBeGreaterThan(10);
  });

  it('opens a turn with another act than the last turn opened with', () => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const random = seeded(seed);
      const first = run('reading', 'codebase', 6, random);
      const second = run('reading', 'codebase', 1, random, WIDE, first.at(-1)!.memory);
      expect(nameOf(second[0]!.step), `seed ${seed}`).not.toBe(nameOf(first[0]!.step));
    }
  });

  it('does not finish two turns in a row with the same gesture', () => {
    let memory = FIRST_STAGE_MEMORY;
    const random = seeded(4);
    const gestures = Array.from({ length: 30 }, () => {
      const result = nextCelebration(memory, random);
      memory = result.memory;
      return result.motion;
    });
    gestures.slice(1).forEach((motion, index) => expect(motion).not.toBe(gestures[index]));
  });
});
