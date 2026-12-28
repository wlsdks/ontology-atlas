import { between, clamp, easeOut, mix, smooth } from '../../../../lib/scene/easing';
import { mixColor, ramp, type LightStop } from '../light';
import { isInFront, newPoint, project, type Camera, type Point } from './camera';
import { circle } from './glow';
import { clearOfWords, type QuietBox } from './quiet';
import type { Place, Repository } from './repository';
import { atNight, sunAt, type Lights } from './timing';

/** One frame of the land: the eye, the lights and what lies over it. */
export interface LandFrame {
  readonly camera: Camera;
  readonly lights: Lights;
  readonly width: number;
  readonly height: number;
  readonly quiet: readonly QuietBox[];
}

/** One place as this frame shows it. The object is kept from frame to frame; only its values change. */
export interface Seen {
  readonly place: Place;
  readonly fromEclipse: number;
  /** When it lands on the ground, as a share of the map's appearing. */
  readonly turn: number;
  /** Where its shadow ends once the eclipse lights it, in map units. */
  readonly shadowX: number;
  readonly shadowY: number;
  readonly point: Point;
  readonly shadowFrom: Point;
  readonly shadowTo: Point;
  /** How far it has come down, 0..1. */
  landed: number;
  /** What distance and the words above leave of it, 0..1. */
  haze: number;
  clear: number;
  /** A part gives way with all its files where the stage would cut it. Read it from the part. */
  room: number;
}

/** The eclipse stands this high, so its light throws every shadow away from it. */
export const ECLIPSE_HEIGHT = 68;
const FALL = { part: 46, file: 70, dust: 110 } as const;
const UNLIT = '#c9cdd8';
const CAUGHT_LIGHT = '#fff0cc';
/** A place lit by the eclipse, from barely to fully. */
const WARM = Array.from({ length: 13 }, (_, step) => mixColor([150, 112, 72], [255, 226, 164], step / 12));

const SHADOW_COLOR = '#050406';
const SHADOW_FADE: readonly LightStop[] = [
  [0, 5, 4, 6, 1],
  [0.55, 5, 4, 6, 0.62],
  [1, 5, 4, 6, 0],
];
/** The strength of a shadow by how brightly its thing is lit, faint ones first. */
const SHADOW_STRENGTHS = [0.6, 0.78, 0.9] as const;

/** Lines of about one strength are drawn as one path: far fewer strokes than one for each line. */
interface Bundle {
  points: Point[];
  ink: string;
  width: number;
}

export function makeLand({ places, links }: Repository, eclipse: Place) {
  const seen = places.map((place): Seen => {
    const reach = (place.height / (ECLIPSE_HEIGHT - place.height)) * (place.kind === 'dust' ? 1.3 : 1.7);
    return {
      place,
      fromEclipse: Math.hypot(place.x - eclipse.x, place.y - eclipse.y),
      turn: Math.hypot(place.x - 190, place.y - 150) / 1500,
      shadowX: place.x + (place.x - eclipse.x) * reach,
      shadowY: place.y + (place.y - eclipse.y) * reach,
      point: newPoint(),
      shadowFrom: newPoint(),
      shadowTo: newPoint(),
      landed: 0,
      haze: 0,
      clear: 1,
      room: 1,
    };
  });
  const roomOf = (one: Seen) => seen[one.place.part]!.room;
  const joined = links.map(([part, file]) => [seen[part]!, seen[file]!] as const);
  const dustShadows: Seen[] = [];
  const shadows: readonly Seen[][] = SHADOW_STRENGTHS.map(() => []);
  const plain = [0, 1, 2, 3, 4].map((step): Bundle => ({ points: [], ink: UNLIT, width: 0.6 + 0.12 * step }));
  const warm = [0, 1, 2].map((): Bundle => ({ points: [], ink: '#ffc877', width: 1 }));

  /** Places everything for this frame; the drawing below reads it. */
  function look({ camera, lights: { t }, height, quiet }: LandFrame) {
    for (const one of seen) {
      const { place, point } = one;
      one.landed = between(t, one.turn * 0.62 - 0.06, one.turn * 0.62 + 0.34);
      project(camera, place.x, place.y, place.height + (1 - easeOut(one.landed)) * FALL[place.kind], point);
      const inFront = isInFront(point);
      one.haze = inFront ? clamp((2100 + 900 * camera.descent - point.depth) / 1300) * clamp((point.y - 40) / 170) : 0;
      one.clear = one.haze > 0 ? clearOfWords(quiet, point.x, point.y) : 0;
      if (place.kind === 'part') one.room = inFront ? clamp((height - 24 - (point.y + 78 * point.k)) / 70) : 0;
    }
  }

  /** Each shadow runs straight away from what was left out. */
  function drawShadows(paint: CanvasRenderingContext2D, { camera, lights, height }: LandFrame) {
    if (lights.sun <= 0.01) return;
    dustShadows.length = 0;
    for (const group of shadows) group.length = 0;
    for (const one of seen) {
      const { place, point, fromEclipse } = one;
      const light = place === eclipse ? 0 : sunAt(lights, fromEclipse);
      if (light < 0.05 || point.y > height + 60 || one.haze * roomOf(one) * clamp(fromEclipse / 34 - 0.6) < 0.05) continue;
      project(camera, place.x, place.y, 0, one.shadowFrom);
      project(camera, one.shadowX, one.shadowY, 0, one.shadowTo);
      if (!isInFront(one.shadowFrom) || !isInFront(one.shadowTo)) continue;
      (place.kind === 'dust' ? dustShadows : shadows[Math.min(2, Math.floor(light * 5))]!).push(one);
    }
    paint.strokeStyle = SHADOW_COLOR;
    paint.lineCap = 'butt';
    paint.globalAlpha = lights.sun * 0.55;
    for (const { place, shadowFrom, shadowTo } of dustShadows) {
      paint.lineWidth = Math.max(0.7, place.radius * 1.5 * shadowFrom.k * 0.9);
      paint.beginPath();
      paint.moveTo(shadowFrom.x, shadowFrom.y);
      paint.lineTo(shadowTo.x, shadowTo.y);
      paint.stroke();
    }
    paint.globalAlpha = 1;
    shadows.forEach((group, index) => {
      for (const one of group) drawLongShadow(paint, one, lights.sun * SHADOW_STRENGTHS[index]!);
    });
  }

  function drawLinks(paint: CanvasRenderingContext2D, { lights }: LandFrame, brightness: number) {
    for (const bundle of plain) bundle.points.length = 0;
    for (const bundle of warm) bundle.points.length = 0;
    for (const [part, file] of joined) {
      if (!isInFront(file.point)) continue;
      const shown = part.haze * Math.min(part.clear, file.clear) * part.room * easeOut(file.landed);
      if (shown <= 0.03) continue;
      plain[Math.min(4, Math.floor(shown * 5))]!.points.push(part.point, file.point);
      const light = sunAt(lights, file.fromEclipse) * shown;
      if (light > 0.06) warm[Math.min(2, Math.floor(light * 6))]!.points.push(part.point, file.point);
    }
    paint.lineCap = 'butt';
    plain.forEach((bundle, step) => strokeBundle(paint, bundle, (0.035 + 0.032 * step) * brightness));
    warm.forEach((bundle, step) => strokeBundle(paint, bundle, 0.16 + 0.16 * step));
  }

  /** `coolness` is how near a place is to the agent's light or the pointer's, 0..1. */
  function drawPlaces(paint: CanvasRenderingContext2D, { camera, lights, width, height }: LandFrame, brightness: number, coolness: (point: Point) => number) {
    // The rim of the eclipse is lower than its middle, and that is where a place catches its light.
    const facing = project(camera, eclipse.x, eclipse.y, ECLIPSE_HEIGHT);
    const facingY = facing.y + 43 * facing.k;
    for (const one of seen) {
      const { place, point, landed } = one;
      if ((place === eclipse && lights.rim > 0) || point.x < -20 || point.x > width + 20 || point.y > height + 20) continue;
      const shown = one.haze * one.clear * roomOf(one) * mix(0.5, 1, landed);
      if (shown < 0.03) continue;
      // It flares for a moment as it lands.
      const flare = landed > 0 && landed < 1 ? Math.sin(Math.PI * landed) : 0;
      const cool = Math.max(coolness(point), flare);
      const light = sunAt(lights, one.fromEclipse);
      const radius = place.radius * point.k * (1 + 0.5 * flare);
      const isWarm = light > 0.045 && cool < 0.5;
      const color = isWarm ? WARM[Math.min(12, Math.floor(light * 17))]! : UNLIT;
      if (place.kind === 'dust') {
        paint.globalAlpha = Math.min(1, shown * Math.max((0.42 + 0.58 * cool) * brightness, isWarm ? 0.3 + light * 1.5 : 0));
        paint.fillStyle = color;
        circle(paint, point.x, point.y, Math.max(0.7, radius));
        paint.fill();
        continue;
      }
      const edge = radius + 1.6 * point.k;
      const strength = Math.min(1, shown * Math.max((0.36 + 0.64 * cool) * brightness, isWarm ? 0.34 + light * 1.5 : 0));
      paint.globalAlpha = shown;
      paint.fillStyle = '#0b0b10';
      circle(paint, point.x, point.y, edge);
      paint.fill();
      paint.globalAlpha = strength;
      paint.strokeStyle = color;
      paint.lineWidth = Math.max(0.8, (place.kind === 'part' ? 1.6 : 1.05) * point.k);
      paint.stroke();
      paint.fillStyle = color;
      paint.globalAlpha = strength * 0.8;
      circle(paint, point.x, point.y, radius * 0.56);
      paint.fill();
      if (isWarm && light > 0.08) {
        const towards = Math.atan2(facingY - point.y, facing.x - point.x);
        paint.globalAlpha = Math.min(1, shown * light * 2.2);
        paint.strokeStyle = CAUGHT_LIGHT;
        paint.lineWidth = 1.5 * point.k;
        paint.beginPath();
        paint.arc(point.x, point.y, edge, towards - 0.85, towards + 0.85);
        paint.stroke();
      }
    }
  }

  /** The file nearest to a point of the stage, unless none is near enough or it already has a label. */
  function fileNear(x: number, y: number, within: number, labelled: ReadonlySet<Place>): Seen | null {
    let nearest: Seen | null = null;
    let least = within;
    for (const one of seen) {
      if (one.place.kind !== 'file' || labelled.has(one.place) || one.haze * one.clear * roomOf(one) < 0.35) continue;
      const distance = Math.hypot(one.point.x - x, one.point.y - y);
      if (distance < least) {
        least = distance;
        nearest = one;
      }
    }
    return nearest;
  }

  return { look, drawShadows, drawLinks, drawPlaces, fileNear };
}

/** How bright the unlit land is: more while it appears, less at night. */
export const landBrightness = (lights: Lights): number => mix(2.5, 1, smooth(between(lights.t, 1, 2))) * atNight(lights, 0.62);

/** A shadow that widens and fades as it runs. */
function drawLongShadow(paint: CanvasRenderingContext2D, { place, shadowFrom, shadowTo }: Seen, strength: number) {
  const width = place.radius * 1.5 * shadowFrom.k * 0.8;
  const [runX, runY] = [shadowTo.x - shadowFrom.x, shadowTo.y - shadowFrom.y];
  const length = Math.hypot(runX, runY) || 1;
  const [sideX, sideY] = [(-runY / length) * width * 0.5, (runX / length) * width * 0.5];
  paint.fillStyle = ramp(paint.createLinearGradient(shadowFrom.x, shadowFrom.y, shadowTo.x, shadowTo.y), strength, SHADOW_FADE);
  paint.beginPath();
  paint.moveTo(shadowFrom.x + sideX * 0.8, shadowFrom.y + sideY * 0.8);
  paint.lineTo(shadowTo.x + sideX * 1.5, shadowTo.y + sideY * 1.5);
  paint.lineTo(shadowTo.x - sideX * 1.5, shadowTo.y - sideY * 1.5);
  paint.lineTo(shadowFrom.x - sideX * 0.8, shadowFrom.y - sideY * 0.8);
  paint.fill();
}

function strokeBundle(paint: CanvasRenderingContext2D, { points, ink, width }: Bundle, strength: number) {
  if (!points.length) return;
  paint.strokeStyle = ink;
  paint.globalAlpha = Math.min(1, strength);
  paint.lineWidth = width;
  paint.beginPath();
  for (let at = 0; at < points.length; at += 2) {
    paint.moveTo(points[at]!.x, points[at]!.y);
    paint.lineTo(points[at + 1]!.x, points[at + 1]!.y);
  }
  paint.stroke();
}
