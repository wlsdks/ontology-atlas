import { SPRING, springState, type Spring } from '@/shared/motion/spring';
import type { ScenePointer } from './scene';

/** A share and a speed this small can no longer be seen, so the spring has come to rest. */
const AT_REST = 0.002;
const AT_REST_PX = 0.2;

export interface PointerAnswer {
  /** Says where the pointer is over the stage, or that it left. */
  set(place: { x: number; y: number } | null): void;
  /** Moves the answer on; false once nothing changes any more. */
  step(ms: number): boolean;
  /** What the scene is drawn with, or nothing while it answers nobody. */
  read(): ScenePointer | undefined;
  /** Forgets the pointer at once. */
  reset(): void;
}

interface Moving {
  value: number;
  velocity: number;
}
const still = (value: number): Moving => ({ value, velocity: 0 });

/** Eases a scene's answer to the pointer in and out, and lets its place follow without a jump. */
export function pointerAnswer(spring: Spring = SPRING.canvas): PointerAnswer {
  let goal: { x: number; y: number } | null = null;
  let x = still(0);
  let y = still(0);
  let share = still(0);

  /** Every retarget starts from the value drawn last and its speed. */
  const towards = (from: Moving, to: number, ms: number): Moving => {
    // The shared spring always travels to 1, so the way left is measured from there.
    const { x: reached, v } = springState(spring, ms / 1000, { x0: 1 + from.value - to, v0: from.velocity });
    return { value: to + reached - 1, velocity: v };
  };
  const near = (one: Moving, to: number, limit: number) => Math.abs(one.value - to) <= limit && Math.abs(one.velocity) <= limit;
  const reset = () => {
    goal = null;
    share = still(0);
  };
  return {
    set(place) {
      // Nobody was there, so there is no place to travel from.
      if (place && !goal && share.value < AT_REST) [x, y] = [still(place.x), still(place.y)];
      goal = place;
    },
    step(ms) {
      const [toX, toY, toShare] = goal ? [goal.x, goal.y, 1] : [x.value, y.value, 0];
      [x, y, share] = [towards(x, toX, ms), towards(y, toY, ms), towards(share, toShare, ms)];
      if (!near(share, toShare, AT_REST) || !near(x, toX, AT_REST_PX) || !near(y, toY, AT_REST_PX)) return true;
      if (goal) [x, y, share] = [still(toX), still(toY), still(1)];
      else reset();
      return false;
    },
    read: () => (share.value === 0 && !goal ? undefined : { x: x.value, y: y.value, k: share.value }),
    reset,
  };
}
