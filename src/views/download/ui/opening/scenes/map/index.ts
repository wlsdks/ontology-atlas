import { between, clamp, easeOut } from '../../../../lib/scene/easing';
import type { MountScene, ScenePointer } from '../../../../lib/scene/scene';
import { paintedCanvas } from '../element';
import { context, fit, layGrain, NO_BOX } from '../light';
import { cameraAt, project, type Camera, type Point } from './camera';
import { discRadius, drawEclipse, makeCorona } from './eclipse';
import { circle, drawGlow, makeGlows, ON_GROUND } from './glow';
import { AGENT_POOL, drawGround, ECLIPSE_POOL, LAMP_POOL } from './ground';
import { agentLightAt, drawAgentLight, drawCaret, drawJourney, drawStops, STOP_HEIGHT, type AgentLight, type Stop } from './journey';
import { makeLabels, quietUnderLabels, uncheckedShown, type Anchors } from './labels';
import { ECLIPSE_HEIGHT, landBrightness, makeLand, type LandFrame } from './land';
import styles from './map.module.css';
import { layRepository, type Place } from './repository';
import { makeTaskLine } from './task-line';
import { atNight, lightsAt, TOTAL_MS } from './timing';

/**
 * The map as a landscape at night. The agent's light crosses it and goes out; what it left out rises
 * as an eclipse, and by that light every file throws its shadow away from the thing that is missing.
 */
export const mount: MountScene = (stage, { text, textBottom }) => {
  const repository = layRepository();
  const { places, told } = repository;
  const leftOut = places[told.history]!;
  const unchecked = [places[told.payment]!, places[told.earlierOrders]!];
  const stops: readonly Stop[] = [
    { place: places[told.rules]!, at: 1.35, lift: 0, changed: false },
    { place: places[told.coupon]!, at: 1.8, lift: 36, changed: true },
    { place: places[told.round]!, at: 2.3, lift: 30, changed: false },
    { place: places[told.total]!, at: 2.7, lift: 34, changed: true },
    { place: places[told.totalTest]!, at: 3.1, lift: 34, changed: true },
  ];
  const labelled: ReadonlySet<Place> = new Set([leftOut, ...unchecked, ...stops.filter(({ changed }) => changed).map(({ place }) => place)]);

  const canvas = paintedCanvas(styles.canvas);
  const labels = makeLabels(text, stops.map(({ place }) => place.name));
  const task = makeTaskLine(text);
  stage.append(canvas, labels.root, task.root);
  layGrain(canvas);
  const paint = context(canvas);
  const land = makeLand(repository, leftOut);
  const glows = makeGlows();
  const corona = makeCorona();

  let box = NO_BOX;
  let top = NaN;
  let line: ReturnType<typeof task.measure> | null = null;

  function draw(ms: number, pointer?: ScenePointer) {
    const t = ms / 1000;
    const next = fit(canvas, stage, box);
    const nextTop = textBottom();
    if (next !== box || nextTop !== top || !line) {
      box = next;
      top = nextTop;
      stage.style.setProperty('--map-text-bottom', `${top}px`);
      line = task.measure(stage);
    }
    const { width, height, dpr } = box;
    const camera = cameraAt(t, { width, height, textBottom: top });
    const lights = lightsAt(t);
    const caret = line.caretAfter(task.write(t));
    const light = agentLightAt(t, camera, caret, stops);
    // The map answers the pointer with a small lamp, and only once it rests.
    const lamp = { x: pointer?.x ?? 0, y: pointer?.y ?? 0, strength: ms >= TOTAL_MS ? (pointer?.k ?? 0) : 0 };
    const foot = project(camera, leftOut.x, leftOut.y);
    const eclipse = project(camera, leftOut.x, leftOut.y, ECLIPSE_HEIGHT);
    const anchors: Anchors = {
      stops: stops.map(({ place, at }) => ({ at, point: project(camera, place.x, place.y, STOP_HEIGHT) })),
      unchecked: unchecked.map(({ x, y }) => project(camera, x, y, STOP_HEIGHT)),
      eclipse,
      eclipseRadius: discRadius(eclipse),
    };

    paint.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint.globalAlpha = 1;
    paint.globalCompositeOperation = 'source-over';
    paint.clearRect(0, 0, width, height);

    paint.globalCompositeOperation = 'lighter';
    if (light) drawGlow(paint, glows.lilac, light.ground.x, light.ground.y, 300 * light.ground.k, 0.5 * light.onGround * lights.agent, ON_GROUND);
    for (const { place, at, changed } of stops) {
      if (!changed) continue;
      const { x, y, k } = project(camera, place.x, place.y);
      drawGlow(paint, glows.lilac, x, y, 190 * k, 0.42 * easeOut(between(t, at, at + 0.5)) * atNight(lights, 0.3), ON_GROUND);
    }
    drawGlow(paint, glows.ember, foot.x, foot.y, Math.min(1, lights.reach / 900) * 760 * foot.k, 0.9 * lights.sun, 0.56);
    if (lamp.strength > 0.01) drawGlow(paint, glows.lilac, lamp.x, lamp.y, 170 * camera.scale, 0.4 * lamp.strength, ON_GROUND);
    drawGround(paint, camera, t, height, 0.035 * atNight(lights, 0.5), [
      ...(light ? [{ color: AGENT_POOL, x: light.ground.x, y: light.ground.y, radius: 280 * light.ground.k, strength: 0.34 * light.onGround * lights.agent }] : []),
      { color: ECLIPSE_POOL, x: foot.x, y: foot.y, radius: 470 * foot.k, strength: 0.36 * lights.sun },
      { color: LAMP_POOL, x: lamp.x, y: lamp.y, radius: 150 * camera.scale, strength: 0.3 * lamp.strength },
    ]);
    paint.globalCompositeOperation = 'source-over';

    const taskBox = { left: line.left - 20, top: 0, right: line.right + 20, bottom: line.bottom + 4, strength: 1, margin: 46 };
    const frame: LandFrame = { camera, lights, width, height, quiet: [taskBox, ...quietUnderLabels(t, anchors)] };
    const brightness = landBrightness(lights);
    land.look(frame);
    land.drawShadows(paint, frame);
    land.drawLinks(paint, frame, brightness);
    land.drawPlaces(paint, frame, brightness, (point) => coolness(point, light, lights.agent, lamp, camera));

    drawJourney(paint, camera, lights, caret, stops, leftOut);
    drawStops(paint, glows, camera, lights, stops);
    drawEclipse(paint, glows, corona, eclipse, lights);
    anchors.unchecked.forEach((point, index) => drawUnchecked(paint, point, uncheckedShown(t, index)));
    if (light) drawAgentLight(paint, glows, light, lights);
    drawCaret(paint, caret, t);

    const under = lamp.strength > 0.02 ? land.fileNear(lamp.x, lamp.y, 46 * camera.scale, labelled) : null;
    if (under) {
      const { place, point } = under;
      paint.globalAlpha = lamp.strength;
      paint.strokeStyle = '#e8eaff';
      paint.lineWidth = 1.4;
      circle(paint, point.x, point.y, (place.radius + 3) * point.k);
      paint.stroke();
      labels.name({ name: place.name, x: Math.min(width - 130, point.x + (place.radius + 8) * point.k), y: point.y - 9, shown: lamp.strength });
    } else {
      labels.name(null);
    }
    labels.draw(lights, width, anchors);
  }

  return {
    total: TOTAL_MS,
    draw,
    destroy() {
      canvas.width = 1;
      canvas.height = 1;
      stage.style.removeProperty('--map-text-bottom');
    },
  };
};

/** How strongly the agent's light or the pointer's lamp falls on a point of the stage, 0..1. */
function coolness(point: Point, light: AgentLight | null, agent: number, lamp: { x: number; y: number; strength: number }, camera: Camera): number {
  let cool = 0;
  if (light && agent > 0) {
    const { x, y, k } = light.ground;
    cool = clamp(1 - Math.hypot(point.x - x, (point.y - y) * 1.5) / k / 150) * agent * light.onGround;
  }
  if (lamp.strength > 0.01) {
    cool = Math.max(cool, lamp.strength * clamp(1.15 - Math.hypot(point.x - lamp.x, (point.y - lamp.y) * 1.4) / (130 * camera.scale)));
  }
  return cool;
}

/** A file nobody checked: a broken ring. */
function drawUnchecked(paint: CanvasRenderingContext2D, { x, y, k }: Point, shown: number) {
  if (shown <= 0) return;
  paint.globalAlpha = shown;
  paint.fillStyle = '#0a0a0d';
  circle(paint, x, y, 7.5 * k);
  paint.fill();
  paint.strokeStyle = '#bdb7a8';
  paint.lineWidth = 1.3 * k;
  paint.lineCap = 'round';
  paint.setLineDash([2.6 * k, 2.4 * k]);
  paint.stroke();
  paint.setLineDash([]);
}
