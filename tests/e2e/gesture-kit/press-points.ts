import { FRAME_MS, type GestureStage } from "./gesture-stage";
import type { Point } from "./gesture-trace";

/** Clear of a disc and its selection ring, so a press near a concept never grabs it. */
const CLEAR_OF_CONCEPTS_PX = 12;

/** Concepts are looked at every ten frames, for at most sixteen seconds of the page's clock. */
const REST_LOOK_FRAMES = 10;
const REST_LOOKS = 100;

/** Neural names its two zones by cursor: `grab` over the dome turns it, `move` outside it pans. */
export type GripZone = "grab" | "move";

/** Ground of the Flat or Neural map a press would land on, nearest the middle of the drawing first. */
async function clearGround(stage: GestureStage, canvasSelector: string): Promise<Point[]> {
  return stage.page.evaluate(
    ({ selector, clearPx }) => {
      const canvas = document.querySelector(selector)!;
      const box = canvas.getBoundingClientRect();
      const nodes = window.__atlasMap!.nodes().filter((node) => !node.hidden);
      const xs = nodes.map((node) => node.x);
      const ys = nodes.map((node) => node.y);
      const centre = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
      const points: { x: number; y: number }[] = [];
      for (let y = 24; y < box.height - 24; y += 12) {
        for (let x = 24; x < box.width - 24; x += 12) {
          if (nodes.some((node) => Math.hypot(node.x - x, node.y - y) < node.radius + clearPx)) continue;
          if (window.__atlasMap!.nodeAt?.(x, y)) continue;
          if (document.elementFromPoint(box.left + x, box.top + y) === canvas) points.push({ x, y });
        }
      }
      const fromCentre = (point: { x: number; y: number }) => Math.hypot(point.x - centre.x, point.y - centre.y);
      points.sort((a, b) => fromCentre(a) - fromCentre(b));
      const onPage = (point: { x: number; y: number }) => ({ x: box.left + point.x, y: box.top + point.y });
      return points.map(onPage);
    },
    { selector: canvasSelector, clearPx: CLEAR_OF_CONCEPTS_PX },
  );
}

/** Draws until no concept moves: a concept let go glides on while the camera rests, and a press would miss it. */
export async function restConcepts({ page }: GestureStage): Promise<void> {
  const places = () => page.evaluate(() => JSON.stringify(window.__atlasMap!.nodes().map((node) => [node.id, Math.round(node.x * 10), Math.round(node.y * 10)])));
  let before = await places();
  for (let look = 0; look < REST_LOOKS; look += 1) {
    await page.clock.runFor(FRAME_MS * REST_LOOK_FRAMES);
    const now = await places();
    if (now === before) return;
    before = now;
  }
  throw new Error("The concepts never came to rest.");
}

/** A point of bare map, nearest the middle of the drawing. */
export async function findGround(stage: GestureStage, canvasSelector: string): Promise<Point> {
  const points = await clearGround(stage, canvasSelector);
  if (points.length === 0) throw new Error("No bare map to press on.");
  return points[0]!;
}

/** Which zone a hover at `point` names, as the person reads it. */
export async function zoneAt(stage: GestureStage, canvasSelector: string, point: Point): Promise<string> {
  await stage.hover(point.x, point.y);
  return stage.page.evaluate((selector) => document.querySelector<HTMLElement>(selector)!.style.cursor, canvasSelector);
}

/** Bare map in one of Neural's zones: for `grab` nearest the dome's middle, for `move` farthest from it. */
export async function findZone(stage: GestureStage, canvasSelector: string, zone: GripZone): Promise<Point> {
  const points = await clearGround(stage, canvasSelector);
  if (zone === "move") points.reverse();
  for (const point of points) if ((await zoneAt(stage, canvasSelector, point)) === zone) return point;
  throw new Error(`No bare map where the cursor reads "${zone}".`);
}

export interface Rim {
  /** Bare map the same distance inside and outside the edge, on one ray from the dome's middle. */
  inside: Point;
  outside: Point;
  isInside: (pointer: Point) => boolean;
}

/** Where Neural's two zones meet, with a press point on either side `marginPx` from the edge, found by hovering. */
export async function findRim(stage: GestureStage, canvasSelector: string, marginPx: number): Promise<Rim> {
  const middle = await findZone(stage, canvasSelector, "grab");
  const size = stage.page.viewportSize()!;
  const isGround = (point: Point) =>
    stage.page.evaluate(
      ({ selector, x, y }) => {
        const canvas = document.querySelector(selector)!;
        const box = canvas.getBoundingClientRect();
        return document.elementFromPoint(x, y) === canvas && !window.__atlasMap!.nodeAt?.(x - box.left, y - box.top);
      },
      { selector: canvasSelector, ...point },
    );
  for (let degrees = 0; degrees < 360; degrees += 15) {
    const ray = { x: Math.cos((degrees * Math.PI) / 180), y: Math.sin((degrees * Math.PI) / 180) };
    const at = (px: number) => ({ x: middle.x + ray.x * px, y: middle.y + ray.y * px });
    let near = 0;
    let far = Math.min(size.width, size.height) / 2;
    if (!(await isGround(at(far))) || (await zoneAt(stage, canvasSelector, at(far))) !== "move") continue;
    while (far - near > 1) {
      const half = (near + far) / 2;
      if ((await zoneAt(stage, canvasSelector, at(half))) === "move") far = half;
      else near = half;
    }
    const [inside, outside] = [at(near - marginPx), at(near + marginPx)];
    if (!(await isGround(inside)) || !(await isGround(outside))) continue;
    return { inside, outside, isInside: (pointer) => (pointer.x - middle.x) * ray.x + (pointer.y - middle.y) * ray.y < near };
  }
  throw new Error("No ray crosses from the dome to bare ground with room to press on both sides.");
}
