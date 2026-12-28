import { between, clamp, easeInOut, easeOut, mix } from '../../../../lib/scene/easing';
import { ramp, type LightStop } from '../light';
import { isInFront, newPoint, project, type Camera, type Point } from './camera';
import { circle, drawGlow, type Glows } from './glow';
import type { Place } from './repository';
import { atNight, DEPARTURE, ECLIPSE, type Lights } from './timing';

/** One file the agent's light comes to. */
export interface Stop {
  readonly place: Place;
  /** When it arrives, in seconds. */
  readonly at: number;
  /** How high it jumps on its way there. */
  readonly lift: number;
  readonly changed: boolean;
}

interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface AgentLight {
  readonly x: number;
  readonly y: number;
  readonly k: number;
  /** The ground under it, and how much of its light has come down there. */
  readonly ground: Point;
  readonly onGround: number;
}

/** The light stands this high over the file it stops at. */
export const STOP_HEIGHT = 12;
const STEPS = 36;

const fading = (red: number, green: number, blue: number, start: number): readonly LightStop[] => [
  [0, red, green, blue, start],
  [1, red, green, blue, 1],
];
const TRAVELLED = fading(179, 185, 255, 0.3);
const TOWARDS_LEFT_OUT = fading(255, 204, 112, 0.12);
const FALLEN: readonly LightStop[] = [
  [0, 179, 185, 255, 0],
  [0.25, 179, 185, 255, 0.18],
  [1, 179, 185, 255, 0.7],
];

/** The way from the written task down to the first file, which leaves the line straight downwards. */
function fall(caret: Spot, first: Spot, share: number): Spot {
  const left = 1 - share;
  const bendY = caret.y + (first.y - caret.y) * 0.62;
  return {
    x: left * left * caret.x + 2 * share * left * (caret.x - 20) + share * share * first.x,
    y: left * left * (caret.y + 20) + 2 * share * left * bendY + share * share * first.y,
  };
}

/** The way from one file to the next, in map units. */
const jump = (from: Spot, to: Spot, share: number, lift: number) => ({
  x: mix(from.x, to.x, share),
  y: mix(from.y, to.y, share),
  height: lift * 4 * share * (1 - share),
});

/** How many stops the light has reached, with the share of the way to the next: 1.5 is halfway to the third. */
function travelled(t: number, stops: readonly Stop[]): number {
  let reached = 0;
  for (let next = 1; next < stops.length; next += 1) {
    const leaves = stops[next - 1]!.at;
    if (t >= leaves) reached = next - 1 + easeInOut(between(t, leaves + 0.1, stops[next]!.at));
  }
  return reached;
}

/** Where the agent's light is, or null before it leaves the task. */
export function agentLightAt(t: number, camera: Camera, caret: Spot, stops: readonly Stop[]): AgentLight | null {
  if (t < DEPARTURE) return null;
  const first = stops[0]!;
  if (t < first.at) {
    const share = easeInOut(between(t, DEPARTURE, first.at));
    const landing = project(camera, first.place.x, first.place.y, STOP_HEIGHT);
    return { ...fall(caret, landing, share), k: mix(1, landing.k, share), ground: project(camera, first.place.x, first.place.y), onGround: share };
  }
  const reached = travelled(t, stops);
  const next = Math.min(stops.length - 1, Math.floor(reached) + 1);
  const { x, y, height } = jump(stops[next - 1]!.place, stops[next]!.place, reached - (next - 1), stops[next]!.lift);
  const at = project(camera, x, y, height + STOP_HEIGHT);
  return { x: at.x, y: at.y, k: at.k, ground: project(camera, x, y), onGround: 1 };
}

const line = Array.from({ length: STEPS + 1 }, newPoint);

/** Draws a part of a jump, from one share of it to another. */
function drawJump(
  paint: CanvasRenderingContext2D,
  camera: Camera,
  from: Spot,
  to: Spot,
  { lift, start, end, color, width, strength, dashed = false }: { lift: number; start: number; end: number; color: readonly LightStop[]; width: number; strength: number; dashed?: boolean },
) {
  line.forEach((point, step) => {
    const { x, y, height } = jump(from, to, mix(start, end, step / STEPS), lift);
    project(camera, x, y, height, point);
  });
  if (!line.every(isInFront)) return;
  const [head, tail] = [line[0]!, line[STEPS]!];
  paint.beginPath();
  paint.moveTo(head.x, head.y);
  for (const { x, y } of line) paint.lineTo(x, y);
  paint.globalAlpha = strength;
  // A gradient without length would paint nothing.
  paint.strokeStyle = ramp(paint.createLinearGradient(head.x, head.y, tail.x + 0.1, tail.y), 1, color);
  paint.lineCap = 'round';
  paint.lineJoin = 'round';
  paint.lineWidth = Math.max(1, width * tail.k);
  if (dashed) paint.setLineDash([9, 9]);
  paint.stroke();
  paint.setLineDash([]);
}

/** The way the light has come, and after the eclipse the way it never took. */
export function drawJourney(paint: CanvasRenderingContext2D, camera: Camera, lights: Lights, caret: Spot, stops: readonly Stop[], leftOut: Place) {
  const { t } = lights;
  const first = stops[0]!;
  if (t > DEPARTURE) {
    const landing = project(camera, first.place.x, first.place.y, STOP_HEIGHT);
    const share = easeInOut(between(t, DEPARTURE, first.at));
    const end = fall(caret, landing, share);
    paint.globalAlpha = atNight(lights, 0.16);
    paint.strokeStyle = ramp(paint.createLinearGradient(caret.x, caret.y, end.x, end.y + 0.1), 1, FALLEN);
    paint.lineWidth = 1.7 * camera.scale;
    paint.beginPath();
    for (let step = 0; step <= 30; step += 1) {
      const { x, y } = fall(caret, landing, (share * step) / 30);
      if (step) paint.lineTo(x, y);
      else paint.moveTo(x, y);
    }
    paint.stroke();
  }
  const reached = travelled(t, stops);
  for (let next = 1; next < stops.length; next += 1) {
    const share = clamp(reached - (next - 1));
    if (share <= 0) break;
    const { place, lift } = stops[next]!;
    drawJump(paint, camera, stops[next - 1]!.place, place, {
      lift: lift + STOP_HEIGHT,
      start: 0.02,
      end: Math.max(0.03, share * 0.98),
      color: TRAVELLED,
      width: 2.1,
      strength: 0.8 * atNight(lights, 0.42),
    });
  }
  const missing = easeInOut(between(t, ECLIPSE + 0.35, ECLIPSE + 0.9));
  if (missing > 0) {
    drawJump(paint, camera, stops.at(-1)!.place, leftOut, { lift: 86, start: 0.05, end: 0.05 + 0.8 * missing, color: TOWARDS_LEFT_OUT, width: 1.8, strength: 0.7, dashed: true });
  }
}

/** Marks each file the light has reached: filled when the agent changed it, a ring when it only read it. */
export function drawStops(paint: CanvasRenderingContext2D, glows: Glows, camera: Camera, lights: Lights, stops: readonly Stop[]) {
  const { t } = lights;
  for (const { place, at, changed } of stops) {
    const shown = easeOut(between(t, at - 0.03, at + 0.3));
    if (shown <= 0) continue;
    const { x, y, k } = project(camera, place.x, place.y, STOP_HEIGHT);
    if (!changed) {
      paint.globalAlpha = shown * 0.8 * atNight(lights, 0.45);
      paint.strokeStyle = '#b7bcff';
      paint.lineWidth = 1.3 * k;
      circle(paint, x, y, (place.radius + 2.6) * k);
      paint.stroke();
      continue;
    }
    const radius = 9.5 * k * (1 + 0.35 * Math.sin(Math.PI * between(t, at, at + 0.42)));
    paint.globalCompositeOperation = 'lighter';
    drawGlow(paint, glows.white, x, y, 46 * k, 0.55 * shown * atNight(lights, 0.2));
    paint.globalCompositeOperation = 'source-over';
    paint.globalAlpha = shown;
    paint.fillStyle = '#0b0c12';
    circle(paint, x, y, radius);
    paint.fill();
    paint.globalAlpha = shown * atNight(lights, 0.78);
    paint.strokeStyle = '#d5d8ff';
    paint.lineWidth = 1.6 * k;
    paint.stroke();
    paint.fillStyle = '#a9aefa';
    circle(paint, x, y, radius * 0.6);
    paint.fill();
  }
}

export function drawAgentLight(paint: CanvasRenderingContext2D, glows: Glows, light: AgentLight, { t, agent }: Lights) {
  if (agent <= 0) return;
  const strength = agent * between(t, DEPARTURE, DEPARTURE + 0.15);
  paint.globalCompositeOperation = 'lighter';
  drawGlow(paint, glows.white, light.x, light.y, 64 * Math.max(0.8, light.k), 0.95 * strength);
  paint.globalCompositeOperation = 'source-over';
  paint.globalAlpha = strength;
  paint.fillStyle = '#fff';
  circle(paint, light.x, light.y, 3.6 * Math.max(0.9, light.k));
  paint.fill();
}

/** The caret of the written task, which shrinks to the point the light leaves from. */
export function drawCaret(paint: CanvasRenderingContext2D, caret: Spot, t: number) {
  if (t >= DEPARTURE + 0.05) return;
  const height = mix(17, 4, between(t, DEPARTURE - 0.12, DEPARTURE));
  paint.globalAlpha = 1 - between(t, DEPARTURE - 0.06, DEPARTURE + 0.05);
  paint.fillStyle = '#dfe2ff';
  paint.beginPath();
  paint.roundRect(caret.x - 1.5, caret.y - height / 2, 3, height, 1.5);
  paint.fill();
}
