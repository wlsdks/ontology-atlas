import { SPRING } from "@/shared/motion/spring";

/** Integration step; a 300-stiffness spring is stable far below it. */
const STEP_S = 0.001;
/**
 * A late frame advances no further than one 60 Hz frame, so a dropped frame slows the motion for an
 * instant instead of jumping it (`docs/DESIGN-SYSTEM.md`, "Continuous values").
 */
const MAX_FRAME_S = 1 / 60;
/** Close enough to the target, and slow enough, that the next frame would draw the same pixels. */
const REST_DISTANCE = 1e-4;
const REST_SPEED = 1e-3;

/**
 * Numbers that follow their targets from the drawn value and its speed on `SPRING.surface`, so a change
 * mid-motion bends it instead of restarting. Pure: the caller supplies the clock and draws `positions`.
 */
export class BandMotion {
  readonly positions: number[];
  private readonly velocities: number[];
  private targets: number[];

  constructor(size: number) {
    this.positions = new Array<number>(size).fill(0);
    this.velocities = new Array<number>(size).fill(0);
    this.targets = new Array<number>(size).fill(0);
  }

  get size(): number {
    return this.positions.length;
  }

  set(targets: readonly number[], mode: "follow" | "instant"): void {
    if (targets.length !== this.positions.length) throw new Error("BandMotion: the number of values changed");
    this.targets = [...targets];
    if (mode === "follow") return;
    targets.forEach((value, i) => {
      this.positions[i] = value;
      this.velocities[i] = 0;
    });
  }

  /** Advances by `seconds` of wall time; false once every value rests on its target. */
  advance(seconds: number): boolean {
    const dt = Math.min(Math.max(seconds, 0), MAX_FRAME_S);
    const { stiffness, dampingRatio } = SPRING.surface;
    const damping = 2 * dampingRatio * Math.sqrt(stiffness);
    let moving = false;
    for (let i = 0; i < this.positions.length; i += 1) {
      let x = this.positions[i]!;
      let v = this.velocities[i]!;
      const target = this.targets[i]!;
      if (x === target && v === 0) continue;
      for (let elapsed = 0; elapsed < dt; elapsed += STEP_S) {
        const h = Math.min(STEP_S, dt - elapsed);
        v += (-stiffness * (x - target) - damping * v) * h;
        x += v * h;
      }
      const scale = Math.max(1, Math.abs(target));
      if (Math.abs(x - target) < REST_DISTANCE * scale && Math.abs(v) < REST_SPEED * scale) {
        x = target;
        v = 0;
      } else {
        moving = true;
      }
      this.positions[i] = x;
      this.velocities[i] = v;
    }
    return moving;
  }
}
